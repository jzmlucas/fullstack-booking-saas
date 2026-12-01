import { parseJson } from "@/lib/api-validation";
import { requireAuth } from "@/lib/auth";
import { pool } from "@/lib/db";
import { enforceRateLimit, rateLimitDimensions, RATE_LIMITS, rateLimitResponse } from "@/lib/rate-limit";
import { getTenantWhatsappCredentials } from "@/lib/whatsapp";
import { normalizeWhatsAppPhone } from "@/lib/utils";
import { syncChatbotKnowledge } from "@/lib/chatbot-ai";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const Schema = z.object({
  enabled: z.boolean(),
  assistantName: z.string().trim().min(2).max(80),
  conversationStyle: z.enum(["direto", "acolhedor", "formal"]),
  audienceNotes: z.string().trim().max(500).default(""),
  averageTicket: z.coerce.number().int().min(0).max(1000000).nullable(),
  welcomeMessage: z.string().trim().min(1).max(500),
  handoffMessage: z.string().trim().min(1).max(500),
  knowledgeNotes: z.string().trim().max(4000).default(""),
  // Accept the previous client field during rollout; retention is fixed server-side.
  memoryRetentionDays: z.coerce.number().int().min(1).max(180).optional(),
}).strict();
const ResumeSchema = z.object({ contact: z.string().trim().regex(/^\+?[0-9 ()-]{10,20}$/) }).strict();

async function authorize(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"]);
  if ("errorResponse" in auth) return { error: auth.errorResponse } as const;
  if (auth.user.isDemo) return { error: NextResponse.json({ error: "O atendente com IA não está disponível na demonstração." }, { status: 403 }) } as const;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelWrite, rateLimitDimensions(request,
    { type: "user", value: auth.user.id }, { type: "tenant", value: auth.user.tenantId }));
  if (!rate.allowed) return { error: rateLimitResponse(rate) } as const;
  if (!pool) return { error: NextResponse.json({ error: "Serviço temporariamente indisponível." }, { status: 503 }) } as const;
  return { auth } as const;
}

export async function GET(request: NextRequest) {
  const result = await authorize(request);
  if ("error" in result) return result.error;
  const { rows } = await pool!.query(`SELECT enabled,"assistant_name","conversation_style","audience_notes","average_ticket","welcome_message","handoff_message","knowledge_notes","memory_retention_days",updated_at,knowledge_synced_at FROM chatbot_settings WHERE tenant_id=$1`, [result.auth.user.tenantId]);
  const settings = rows[0];
  const knowledgeStatus = !settings?.enabled ? "disabled"
    : settings.knowledge_synced_at && new Date(settings.knowledge_synced_at).getTime() >= new Date(settings.updated_at).getTime()
      ? "ready" : "pending";
  return NextResponse.json({ knowledgeStatus, settings: settings ? { ...settings, memory_retention_days: 7 } : {
    enabled: false, assistant_name: "Atendente", conversation_style: "acolhedor", audience_notes: "", average_ticket: null,
    welcome_message: "Olá! Como posso ajudar com seu atendimento?", handoff_message: "Vou encaminhar você para o atendimento do estabelecimento.", knowledge_notes: "", memory_retention_days: 7,
  } });
}

export async function PUT(request: NextRequest) {
  const result = await authorize(request);
  if ("error" in result) return result.error;
  const parsed = await parseJson(request, Schema);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  if (parsed.data.enabled) {
    const credentials = await getTenantWhatsappCredentials(result.auth.user.tenantId);
    if (!credentials || credentials.status !== "CONECTADO") return NextResponse.json({ error: "Conecte o WhatsApp do estabelecimento antes de ativar o chatbot." }, { status: 409 });
    if (!process.env.GEMINI_API_KEY) return NextResponse.json({ error: "O provedor de IA não está configurado. Defina GEMINI_API_KEY no .env.local e reinicie com docker compose --env-file .env.local up -d --build." }, { status: 503 });
    if ((process.env.CHATBOT_INTERNAL_TOKEN || "").length < 32) return NextResponse.json({ error: "O serviço do atendente de IA não está configurado corretamente. Defina CHATBOT_INTERNAL_TOKEN com pelo menos 32 caracteres no .env.local e reinicie com docker compose --env-file .env.local up -d --build." }, { status: 503 });
    try {
      await syncChatbotKnowledge(result.auth.user.tenantId, parsed.data.knowledgeNotes);
    } catch (error) {
      console.error("[chatbot activation] knowledge sync failed", error instanceof Error ? error.message : "unknown error");
      return NextResponse.json({ error: "Não foi possível preparar as informações do atendente. Confira o serviço de IA e tente ativar novamente." }, { status: 503 });
    }
  }
  const d = parsed.data;
  const client = await pool!.connect();
  try {
    await client.query(`INSERT INTO chatbot_settings(tenant_id,enabled,assistant_name,conversation_style,audience_notes,average_ticket,welcome_message,handoff_message,knowledge_notes,memory_retention_days,updated_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW())
      ON CONFLICT(tenant_id) DO UPDATE SET enabled=EXCLUDED.enabled,assistant_name=EXCLUDED.assistant_name,
        conversation_style=EXCLUDED.conversation_style,audience_notes=EXCLUDED.audience_notes,average_ticket=EXCLUDED.average_ticket,
        welcome_message=EXCLUDED.welcome_message,handoff_message=EXCLUDED.handoff_message,knowledge_notes=EXCLUDED.knowledge_notes,memory_retention_days=EXCLUDED.memory_retention_days,updated_at=NOW()`,
      [result.auth.user.tenantId,d.enabled,d.assistantName,d.conversationStyle,d.audienceNotes,d.averageTicket,d.welcomeMessage,d.handoffMessage,d.knowledgeNotes,7]);
    if (d.enabled) await pool!.query(`UPDATE chatbot_settings SET knowledge_synced_at=NOW(),knowledge_attempted_at=NOW() WHERE tenant_id=$1`, [result.auth.user.tenantId]);
    return NextResponse.json({ success: true, message: d.enabled ? "Atendente ativado e pronto para responder." : "Configurações do atendente salvas.", knowledgeStatus: d.enabled ? "ready" : "disabled" });
  } catch (error) {
    console.error("[chatbot settings save]", error);
    return NextResponse.json({ error: "Não foi possível salvar as configurações do atendente. Tente novamente." }, { status: 500 });
  } finally {
    client.release();
  }
}

export async function POST(request: NextRequest) {
  const result = await authorize(request);
  if ("error" in result) return result.error;
  const parsed = await parseJson(request, ResumeSchema);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  let contact: string;
  try { contact = normalizeWhatsAppPhone(parsed.data.contact); }
  catch { return NextResponse.json({ error: "Informe um telefone válido com DDD." }, { status: 400 }); }
  const resumed = await pool!.query(
    `UPDATE chatbot_conversations SET status='bot',pending_action=NULL,last_interaction_at=NOW()
     WHERE tenant_id=$1 AND contact=$2 AND status='human' RETURNING id`,
    [result.auth.user.tenantId, contact],
  );
  if (!resumed.rowCount) return NextResponse.json({ error: "Não encontrei uma conversa pausada para esse telefone." }, { status: 404 });
  return NextResponse.json({ success: true, message: "Atendimento automático retomado para esse contato." });
}

export async function DELETE(request: NextRequest) {
  const result = await authorize(request);
  if ("error" in result) return result.error;
  const deleted = await pool!.query(`DELETE FROM chatbot_conversations WHERE tenant_id=$1`, [result.auth.user.tenantId]);
  return NextResponse.json({ success: true, conversationsDeleted: deleted.rowCount || 0 });
}
