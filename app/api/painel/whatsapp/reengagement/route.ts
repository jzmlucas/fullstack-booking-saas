import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { pool } from "@/lib/db";
import { parseJson } from "@/lib/api-validation";
import { enforceRateLimit, rateLimitResponse, rateLimitDimensions, RATE_LIMITS } from "@/lib/rate-limit";
import { getTenantSettings, PLAN_SETTINGS_CAPABILITIES } from "@/lib/tenant-settings";
import { findTenantById } from "@/lib/server-data";
import { normalizeWhatsAppTemplate } from "@/lib/whatsapp-template";

const Schema = z.object({
  enabled: z.boolean(),
  inactiveDays: z.number().int().min(7).max(180),
  cooldownDays: z.number().int().min(7).max(180),
  messageTemplate: z.string().trim().min(10).max(500).optional(),
}).strict();

const DEFAULT_TEMPLATE =
  "Olá {{nome}}! 😊 Já faz {{dias}} dias desde seu último {{servico}} na *{{estabelecimento}}*.\n\nGostaria de agendar novamente?\n{{link}}";

export async function GET(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelSensitive, rateLimitDimensions(
    request, { type: "user", value: auth.user.id }, { type: "tenant", value: auth.user.tenantId }
  ));
  if (!rate.allowed) return rateLimitResponse(rate);
  if (!pool) return NextResponse.json({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, { status: 503 });

  await pool.query(
    `INSERT INTO whatsapp_reengagement_settings (tenant_id)
     VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING`,
    [auth.user.tenantId]
  );
  const { rows } = await pool.query(
    `SELECT enabled,inactive_days,cooldown_days,message_template
       FROM whatsapp_reengagement_settings WHERE tenant_id=$1`,
    [auth.user.tenantId]
  );
  const s = rows[0];
  const tenant = await findTenantById(auth.user.tenantId);
  const effective = tenant ? await getTenantSettings(tenant.id, tenant.plan) : null;
  return NextResponse.json({
    settings: {
      enabled: Boolean(effective?.whatsapp_reengagement_enabled),
      inactiveDays: Number(s?.inactive_days ?? 30),
      cooldownDays: Number(s?.cooldown_days ?? 30),
      messageTemplate: normalizeWhatsAppTemplate(s?.message_template || DEFAULT_TEMPLATE),
    },
  });
}

export async function PUT(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelWrite, rateLimitDimensions(
    request, { type: "user", value: auth.user.id }, { type: "tenant", value: auth.user.tenantId }
  ));
  if (!rate.allowed) return rateLimitResponse(rate);
  if (!pool) return NextResponse.json({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, { status: 503 });

  const parsed = await parseJson(request, Schema);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const tenant = await findTenantById(auth.user.tenantId);
  if (!tenant) return NextResponse.json({ error: "Estabelecimento não encontrado." }, { status: 404 });
  if (!PLAN_SETTINGS_CAPABILITIES[tenant.plan].whatsapp_reengagement_enabled && parsed.data.enabled) {
    return NextResponse.json({ error: "O retorno automático está disponível em todos os planos, respeitando a cota mensal de mensagens.", code: "PLAN_FEATURE_LOCKED" }, { status: 403 });
  }

  await pool.query(
    `INSERT INTO whatsapp_reengagement_settings
       (tenant_id,enabled,inactive_days,cooldown_days,message_template)
     VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (tenant_id) DO UPDATE SET
       enabled=EXCLUDED.enabled,
       inactive_days=EXCLUDED.inactive_days,
       cooldown_days=EXCLUDED.cooldown_days,
       message_template=EXCLUDED.message_template,
       updated_at=NOW()`,
    [
      auth.user.tenantId,
      parsed.data.enabled,
      parsed.data.inactiveDays,
      parsed.data.cooldownDays,
      normalizeWhatsAppTemplate(parsed.data.messageTemplate || DEFAULT_TEMPLATE),
    ]
  );

  await pool.query(
    `INSERT INTO tenant_settings (tenant_id, whatsapp_reengagement_enabled)
     VALUES ($1,$2)
     ON CONFLICT (tenant_id) DO UPDATE SET
       whatsapp_reengagement_enabled = EXCLUDED.whatsapp_reengagement_enabled,
       updated_at = NOW()`,
    [auth.user.tenantId, parsed.data.enabled]
  );

  return NextResponse.json({ success: true, message: "Automação de reengajamento atualizada." });
}
