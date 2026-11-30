import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { pool } from "@/lib/db";
import { ANALYSIS_PROMPT_VERSION, buildSnapshot, monthKey } from "@/lib/ai-analysis";
import { GEMINI_PROMPT_VERSION, generateGeminiAnalysis, type AnalysisKind } from "@/lib/ai-analysis-gemini";
import { enforceRateLimit, RATE_LIMITS, rateLimitDimensions, rateLimitResponse } from "@/lib/rate-limit";
import { sameOriginRequest, securityHeaders } from "@/lib/security";
import { ANALYSIS_PRICE_CENTS } from "@/lib/ai-analysis-mp";
import { buildIntelligencePayload } from "@/lib/business-intelligence";
import type { Snapshot } from "@/lib/ai-analysis";

export const dynamic = "force-dynamic";
const respond = (body: unknown, status = 200) => securityHeaders(NextResponse.json(body, { status }));
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: NextRequest, previewOnly = false) {
  const auth = await requireAuth(request, ["owner"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  if (auth.user.isDemo) return respond({ error: "Análises com IA não estão disponíveis na demonstração." }, 403);
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelRead, rateLimitDimensions(request,
    { type: "user", value: auth.user.id }, { type: "tenant", value: auth.user.tenantId }));
  if (!rate.allowed) return rateLimitResponse(rate);
  if (!pool) return respond({ error: "Banco de dados indisponível." }, 503);
  const tenantId = auth.user.tenantId;
  const id = request.nextUrl.searchParams.get("id");
  try {
    if (id) {
      if (!uuid.test(id)) return respond({ error: "Relatório inválido." }, 400);
      const result = await pool.query(
        `SELECT id, report_type, period_start, period_end, timezone, snapshot, analysis, model, created_at, completed_at
           FROM ai_analysis_reports WHERE id=$1 AND tenant_id=$2 AND status='complete'
             AND ($3::boolean = false OR (model='simulated-fixture' AND prompt_version=$4))`, [id, tenantId, previewOnly, ANALYSIS_PROMPT_VERSION]);
      return result.rows[0] ? respond({ report: { ...result.rows[0], intelligence: buildIntelligencePayload(result.rows[0].snapshot as Snapshot) } }) : respond({ error: "Relatório não encontrado." }, 404);
    }
    const page = Number(request.nextUrl.searchParams.get("page") || "1");
    if (!Number.isInteger(page) || page < 1 || page > 1000) return respond({ error: "Página inválida." }, 400);
    const result = await pool.query(
      `SELECT id, report_type, period_start, period_end, created_at, completed_at
         FROM ai_analysis_reports WHERE tenant_id=$1 AND status='complete'
           AND ($3::boolean = false OR (model='simulated-fixture' AND prompt_version=$4))
        ORDER BY created_at DESC LIMIT 21 OFFSET $2`, [tenantId, (page - 1) * 20, previewOnly, ANALYSIS_PROMPT_VERSION]);
    const quota = await pool.query<{ month_key: string; free_used: boolean; paid_credits: string }>(
      `SELECT to_char(NOW() AT TIME ZONE COALESCE(t.timezone,'America/Sao_Paulo'),'YYYY-MM') AS month_key,
        EXISTS(SELECT 1 FROM ai_analysis_reports r WHERE r.tenant_id=t.id AND r.month_key=to_char(NOW() AT TIME ZONE COALESCE(t.timezone,'America/Sao_Paulo'),'YYYY-MM') AND r.source='free' AND r.status IN ('pending','complete')) AS free_used,
        (SELECT COUNT(*)::text FROM ai_analysis_purchases p WHERE p.tenant_id=t.id AND p.month_key=to_char(NOW() AT TIME ZONE COALESCE(t.timezone,'America/Sao_Paulo'),'YYYY-MM') AND p.status='paid' AND p.provider='asaas') AS paid_credits
       FROM tenants t WHERE t.id=$1`, [tenantId]);
    const currentStatistics = buildIntelligencePayload(await buildSnapshot(pool, tenantId));
    return respond({ reports: result.rows.slice(0, 20), hasMore: result.rows.length > 20, currentStatistics,
      quota: { month: quota.rows[0]?.month_key, freeAvailable: !quota.rows[0]?.free_used,
        paidCredits: Number(quota.rows[0]?.paid_credits || 0), extraPriceCents: ANALYSIS_PRICE_CENTS,
        purchasesEnabled: process.env.AI_ANALYSIS_PURCHASES_ENABLED === "true" } });
  } catch {
    return respond({ error: "Não foi possível carregar os relatórios." }, 500);
  }
}
export async function POST(request: NextRequest) {
  const origin = sameOriginRequest(request);
  if (!origin.allowed) return respond({ error: "Origem da solicitação inválida." }, 403);
  const auth = await requireAuth(request, ["owner"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  if (auth.user.isDemo) return respond({ error: "Análises com IA não estão disponíveis na demonstração." }, 403);
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelCreate, rateLimitDimensions(request,
    { type: "user", value: auth.user.id }, { type: "tenant", value: auth.user.tenantId }));
  if (!rate.allowed) return rateLimitResponse(rate);
  if (!pool) return respond({ error: "Banco de dados indisponível." }, 503);
  let kind: AnalysisKind;
  try {
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 1024) return respond({ error: "Solicitação muito grande." }, 413);
    const body = JSON.parse(raw) as { type?: unknown };
    if (body.type !== "simple" && body.type !== "full") return respond({ error: "Tipo de análise inválido." }, 400);
    kind = body.type;
  } catch { return respond({ error: "JSON inválido." }, 400); }
  if (!process.env.GEMINI_API_KEY?.trim()) return respond({ error: "Análise temporariamente indisponível." }, 503);
  const tenantId = auth.user.tenantId;
  let reportId: string | null = null;
  let purchaseId: string | null = null;
  try {
    const snapshot = await buildSnapshot(pool, tenantId);
    if (snapshot.totals.bookings === 0) return respond({ error: "Ainda não há agendamentos nos últimos 30 dias para analisar." }, 422);
    const month = monthKey(snapshot.period.timezone);
    const client = await pool.connect();
    let availability: "ready" | "busy" | "payment" | "limit" = "ready";
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`analysis:${tenantId}`]);
      const attempts = await client.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM ai_analysis_reports WHERE tenant_id=$1 AND created_at >= NOW()-INTERVAL '24 hours'
           AND status IN ('pending','complete') AND model IS DISTINCT FROM 'simulated-fixture'`, [tenantId]);
      if (Number(attempts.rows[0]?.count || 0) >= 5) availability = "limit";
      const stale = await client.query<{ purchase_id: string | null }>(
        `UPDATE ai_analysis_reports SET status='failed' WHERE tenant_id=$1 AND status='pending'
         AND created_at < NOW()-INTERVAL '3 minutes' RETURNING purchase_id`, [tenantId]);
      for (const row of stale.rows) if (row.purchase_id) await client.query(
        `UPDATE ai_analysis_purchases SET status='paid' WHERE id=$1 AND tenant_id=$2 AND status='reserved'`, [row.purchase_id, tenantId]);
      const busy = await client.query(`SELECT 1 FROM ai_analysis_reports WHERE tenant_id=$1 AND status='pending'`, [tenantId]);
      if (busy.rowCount && availability === "ready") availability = "busy";
      if (availability === "ready" && kind === "simple") {
        const free = await client.query<{ id: string }>(
          `INSERT INTO ai_analysis_reports (tenant_id, created_by, status, period_start, period_end, timezone, month_key, source, report_type, prompt_version)
           VALUES ($1,$2,'pending',$3,$4,$5,$6,'free','simple',$7) ON CONFLICT DO NOTHING RETURNING id`,
          [tenantId, auth.user.userId || auth.user.id, snapshot.period.start, snapshot.period.end, snapshot.period.timezone, month, GEMINI_PROMPT_VERSION]);
        reportId = free.rows[0]?.id || null;
        if (!reportId) availability = "limit";
      }
      if (availability === "ready" && kind === "full") {
          const credit = await client.query<{ id: string }>(
            `SELECT id FROM ai_analysis_purchases WHERE tenant_id=$1 AND month_key=$2 AND status='paid' AND provider='asaas'
             ORDER BY created_at LIMIT 1 FOR UPDATE`, [tenantId, month]);
          purchaseId = credit.rows[0]?.id || null;
          if (!purchaseId) availability = "payment";
          else {
            await client.query(`UPDATE ai_analysis_purchases SET status='reserved' WHERE id=$1 AND tenant_id=$2 AND status='paid'`, [purchaseId, tenantId]);
            const paid = await client.query<{ id: string }>(
              `INSERT INTO ai_analysis_reports (tenant_id, created_by, status, period_start, period_end, timezone, month_key, source, report_type, purchase_id, prompt_version)
               VALUES ($1,$2,'pending',$3,$4,$5,$6,'paid','full',$7,$8) RETURNING id`,
              [tenantId, auth.user.userId || auth.user.id, snapshot.period.start, snapshot.period.end, snapshot.period.timezone, month, purchaseId, GEMINI_PROMPT_VERSION]);
            reportId = paid.rows[0].id;
          }
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally { client.release(); }
    if (availability === "busy") return respond({ error: "Já existe uma análise em andamento para este estabelecimento." }, 409);
    if (availability === "limit") return respond({ error: kind === "simple" ? "A análise simples gratuita deste mês já foi utilizada ou o limite de tentativas foi atingido." : "Limite de tentativas de análise atingido. Tente novamente mais tarde." }, 429);
    if (availability === "payment") return respond({ error: "A análise completa é paga. Compre um crédito e aguarde a confirmação do Pix." }, 402);
    const { analysis, model, usage } = await generateGeminiAnalysis(snapshot, kind);
    const finish = await pool.connect();
    try {
      await finish.query("BEGIN");
      if (purchaseId) {
        const reserved = await finish.query(
          `SELECT id FROM ai_analysis_purchases WHERE id=$1 AND tenant_id=$2 AND status='reserved' FOR UPDATE`,
          [purchaseId, tenantId]);
        if (!reserved.rowCount) throw new Error("Crédito da análise não está mais disponível.");
      }
      const completed = await finish.query(
        `UPDATE ai_analysis_reports SET status='complete', snapshot=$3::jsonb, analysis=$4::jsonb,
                model=$5, input_tokens=$6, output_tokens=$7, completed_at=NOW()
          WHERE id=$1 AND tenant_id=$2 AND status='pending' RETURNING id`,
        [reportId, tenantId, JSON.stringify(snapshot), JSON.stringify(analysis), model, usage.inputTokens, usage.outputTokens]);
      if (!completed.rowCount) throw new Error("Reserva de análise expirada.");
      if (purchaseId) {
        const consumed = await finish.query(
          `UPDATE ai_analysis_purchases SET status='consumed', consumed_at=NOW()
            WHERE id=$1 AND tenant_id=$2 AND status='reserved' RETURNING id`, [purchaseId, tenantId]);
        if (!consumed.rowCount) throw new Error("Crédito da análise não está mais disponível.");
      }
      await finish.query("COMMIT");
    } catch (error) {
      await finish.query("ROLLBACK").catch(() => {});
      throw error;
    } finally { finish.release(); }
    return respond({ id: reportId }, 201);
  } catch (error) {
    if (reportId) {
      await pool.query(`UPDATE ai_analysis_reports SET status='failed' WHERE id=$1 AND tenant_id=$2 AND status='pending'`, [reportId, tenantId]).catch(() => {});
      if (purchaseId) await pool.query(`UPDATE ai_analysis_purchases SET status='paid' WHERE id=$1 AND tenant_id=$2 AND status='reserved'`, [purchaseId, tenantId]).catch(() => {});
    }
    console.error("[ai-analysis] generation failed", error instanceof Error && error.message.startsWith("Gemini indisponível (") ? error.message : error instanceof Error ? error.name : "unknown");
    return respond({ error: "Não foi possível gerar a análise. Tente novamente mais tarde." }, 502);
  }
}
