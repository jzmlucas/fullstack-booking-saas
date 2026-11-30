import type { Pool } from "pg";
import { buildSnapshot } from "./ai-analysis";
import { GEMINI_PROMPT_VERSION, generateGeminiAnalysis } from "./ai-analysis-gemini";

/** Database-backed work: an approved Pix survives webhook and worker restarts. */
export async function processPaidAnalysisQueue(db: Pool): Promise<void> {
  if (process.env.AI_ANALYSIS_ENABLED !== "true" || process.env.AI_ANALYSIS_PURCHASES_ENABLED !== "true" || !process.env.GEMINI_API_KEY) return;
  await db.query(`WITH stale AS (
    UPDATE ai_analysis_reports r SET status='failed'
     FROM ai_analysis_purchases p
     WHERE r.purchase_id=p.id AND p.provider='mercadopago' AND r.status='pending' AND r.created_at < NOW()-INTERVAL '3 minutes'
     RETURNING purchase_id
  ) UPDATE ai_analysis_purchases p SET status='paid',next_attempt_at=NOW()
    FROM stale WHERE p.id=stale.purchase_id AND p.provider='mercadopago' AND p.status='reserved'`);
  const ready = await db.query<{ id: string }>(`SELECT id FROM ai_analysis_purchases WHERE provider='mercadopago' AND status='paid' AND generation_attempts<3 AND next_attempt_at<=NOW() ORDER BY paid_at LIMIT 10`);
  for (const candidate of ready.rows) await processOne(db, candidate.id);
}

async function processOne(db: Pool, purchaseId: string): Promise<void> {
  const client = await db.connect();
  let tenantId: string | null = null;
  let reportId: string | null = null;
  try {
    await client.query("BEGIN");
    const selected = await client.query<{ tenant_id: string }>(`SELECT tenant_id FROM ai_analysis_purchases WHERE id=$1 AND provider='mercadopago' AND status='paid' AND generation_attempts<3 AND next_attempt_at<=NOW() FOR UPDATE SKIP LOCKED`, [purchaseId]);
    tenantId = selected.rows[0]?.tenant_id || null;
    if (!tenantId) { await client.query("COMMIT"); return; }
    const lock = await client.query<{ locked: boolean }>(`SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS locked`, [`analysis:${tenantId}`]);
    if (!lock.rows[0]?.locked) { await client.query("COMMIT"); return; }
    const busy = await client.query(`SELECT 1 FROM ai_analysis_reports WHERE tenant_id=$1 AND status='pending'`, [tenantId]);
    if (busy.rowCount) { await client.query("COMMIT"); return; }
    const claimed = await client.query(`UPDATE ai_analysis_purchases SET status='reserved',generation_attempts=generation_attempts+1 WHERE id=$1 AND status='paid' RETURNING id`, [purchaseId]);
    if (!claimed.rowCount) { await client.query("COMMIT"); return; }
    const snapshot = await buildSnapshot(db, tenantId);
    if (!snapshot.totals.bookings) {
      await client.query(`UPDATE ai_analysis_purchases SET status='paid',next_attempt_at=NOW()+INTERVAL '1 hour' WHERE id=$1 AND status='reserved'`, [purchaseId]);
      await client.query("COMMIT");
      return;
    }
    const inserted = await client.query<{ id: string }>(`INSERT INTO ai_analysis_reports(tenant_id,status,period_start,period_end,timezone,month_key,source,report_type,purchase_id,prompt_version) VALUES($1,'pending',$2,$3,$4,to_char(NOW() AT TIME ZONE $4,'YYYY-MM'),'paid','full',$5,$6) RETURNING id`, [tenantId, snapshot.period.start, snapshot.period.end, snapshot.period.timezone, purchaseId, GEMINI_PROMPT_VERSION]);
    reportId = inserted.rows[0].id;
    await client.query("COMMIT");
    const { analysis, model, usage } = await generateGeminiAnalysis(snapshot, "full");
    await client.query("BEGIN");
    const reserved = await client.query(`SELECT id FROM ai_analysis_purchases WHERE id=$1 AND status='reserved' FOR UPDATE`, [purchaseId]);
    if (!reserved.rowCount) throw new Error("Pagamento não está mais válido.");
    await client.query(`UPDATE ai_analysis_reports SET status='complete',snapshot=$3::jsonb,analysis=$4::jsonb,model=$5,input_tokens=$6,output_tokens=$7,completed_at=NOW() WHERE id=$1 AND tenant_id=$2 AND status='pending'`, [reportId, tenantId, JSON.stringify(snapshot), JSON.stringify(analysis), model, usage.inputTokens, usage.outputTokens]);
    await client.query(`UPDATE ai_analysis_purchases SET status='consumed',consumed_at=NOW() WHERE id=$1 AND status='reserved'`, [purchaseId]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (reportId && tenantId) {
      await db.query(`UPDATE ai_analysis_reports SET status='failed' WHERE id=$1 AND tenant_id=$2 AND status='pending'`, [reportId, tenantId]).catch(() => {});
      await db.query(`UPDATE ai_analysis_purchases SET status='paid',next_attempt_at=NOW()+INTERVAL '5 minutes' WHERE id=$1 AND tenant_id=$2 AND status='reserved'`, [purchaseId, tenantId]).catch(() => {});
    }
    console.error("[ai-analysis-paid-worker]", error instanceof Error ? error.name : "unknown");
  } finally { client.release(); }
}
