import { parseJson } from "@/lib/api-validation";
import { requireAuth } from "@/lib/auth";
import { pool } from "@/lib/db";
import { enforceRateLimit, RATE_LIMITS, rateLimitDimensions, rateLimitResponse } from "@/lib/rate-limit";
import { findTenantById } from "@/lib/server-data";
import { getTenantSettings, PLAN_SETTINGS_CAPABILITIES } from "@/lib/tenant-settings";
import { GoogleReviewUrlSchema } from "@/lib/schemas";
import {
  DEFAULT_TEMPLATES,
  TEMPLATE_DEFINITIONS,
  findUnknownVariables,
  normalizeWhatsAppTemplate,
  type WhatsAppTemplateKey,
} from "@/lib/whatsapp-template";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const TEMPLATE_KEYS = TEMPLATE_DEFINITIONS.map((definition) => definition.key) as WhatsAppTemplateKey[];

const TemplatesSchema = z.record(
  z.string().min(1),
  z.string().trim().min(10).max(500),
);

const Schema = z.object({
  remindersEnabled: z.boolean(),
  reminderHours: z.coerce.number().int().refine((value) => value === 1 || value === 2),
  reminderWindow: z.enum(["SAME_DAY", "DOUBLE_STEP"]).default("SAME_DAY"),
  postServiceMessageEnabled: z.boolean().default(false),
  postServiceDelayHours: z.coerce.number().int().min(1).max(168).default(24),
  googleReviewUrl: GoogleReviewUrlSchema.default(""),
  googleReviewPromptEnabled: z.boolean().default(false),
  reengagementEnabled: z.boolean(),
  inactiveDays: z.number().int().min(7).max(180),
  cooldownDays: z.number().int().min(7).max(180),
  templates: TemplatesSchema,
  // Compatibilidade com versões anteriores do painel.
  messageTemplate: z.string().trim().min(10).max(500).optional(),
}).strict();

async function authorize(request: NextRequest, sensitive = false) {
  const auth = await requireAuth(request, ["owner"]);
  if ("errorResponse" in auth) return { error: auth.errorResponse } as const;

  const rate = await enforceRateLimit(
    request,
    sensitive ? RATE_LIMITS.panelSensitive : RATE_LIMITS.panelWrite,
    rateLimitDimensions(
      request,
      { type: "user", value: auth.user.id },
      { type: "tenant", value: auth.user.tenantId }
    )
  );
  if (!rate.allowed) return { error: rateLimitResponse(rate) } as const;

  if (!pool) {
    return { error: NextResponse.json({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, { status: 503 }) } as const;
  }

  return { auth } as const;
}

async function ensureTemplateRows(tenantId: string) {
  await pool!.query(
    `INSERT INTO whatsapp_message_templates (tenant_id, message_type, template)
     SELECT $1, x.message_type, x.template
       FROM jsonb_to_recordset($2::jsonb) AS x(message_type text, template text)
     ON CONFLICT (tenant_id, message_type) DO NOTHING`,
    [
      tenantId,
      JSON.stringify(
        TEMPLATE_KEYS.map((key) => ({
          message_type: key,
          template: DEFAULT_TEMPLATES[key],
        }))
      ),
    ]
  );
}

export async function GET(request: NextRequest) {
  const result = await authorize(request, true);
  if ("error" in result) return result.error;

  const tenant = await findTenantById(result.auth.user.tenantId);
  if (!tenant) return NextResponse.json({ error: "Estabelecimento não encontrado." }, { status: 404 });

  await ensureTemplateRows(tenant.id);

  const [settings, reengagement, templates] = await Promise.all([
    getTenantSettings(tenant.id, tenant.plan),
    pool!.query(
      `SELECT inactive_days, cooldown_days
         FROM whatsapp_reengagement_settings
        WHERE tenant_id = $1
        LIMIT 1`,
      [tenant.id]
    ),
    pool!.query(
      `SELECT message_type, template
         FROM whatsapp_message_templates
        WHERE tenant_id = $1`,
      [tenant.id]
    ),
  ]);

  const templateMap: Record<string, string> = { ...DEFAULT_TEMPLATES };
  for (const row of templates.rows) templateMap[row.message_type] = normalizeWhatsAppTemplate(row.template);

  const capabilities = PLAN_SETTINGS_CAPABILITIES[tenant.plan];

  return NextResponse.json({
    settings: {
      remindersEnabled: Boolean(settings.whatsapp_reminders_enabled),
      reminderHours: settings.reminder_hours,
      reminderWindow: settings.reminder_window || "SAME_DAY",
      postServiceMessageEnabled: Boolean(settings.post_service_message_enabled),
      postServiceDelayHours: settings.post_service_delay_hours,
      googleReviewUrl: settings.google_review_url || "",
      googleReviewPromptEnabled: Boolean(settings.google_review_prompt_enabled),
      reengagementEnabled: Boolean(settings.whatsapp_reengagement_enabled),
      inactiveDays: Number(reengagement.rows[0]?.inactive_days ?? 30),
      cooldownDays: Number(reengagement.rows[0]?.cooldown_days ?? 30),
      templates: templateMap,
      // Campo legado mantido para compatibilidade.
      messageTemplate: templateMap.reengagement,
    },
    preview: {
      establishmentName: tenant.name,
      contactPhone: tenant.contact_phone || "",
      whatsappPhone: tenant.whatsapp_phone,
      publicUrl: `${(process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "")}/${tenant.slug}`,
      manageUrl: `${(process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "")}/${tenant.slug}/meu-agendamento/EXEMPLO`,
    },
    capabilities: {
      reminders: Boolean(capabilities.whatsapp_reminders_enabled),
      reminderHours: Boolean(capabilities.reminder_hours),
      reminderWindow: Boolean(capabilities.reminder_window),
      postService: Boolean(capabilities.post_service_message_enabled),
      postServiceDelay: Boolean(capabilities.post_service_delay_hours),
      reengagement: Boolean(capabilities.whatsapp_reengagement_enabled),
    },
    templateDefinitions: TEMPLATE_DEFINITIONS,
  });
}

export async function PUT(request: NextRequest) {
  const result = await authorize(request);
  if ("error" in result) return result.error;

  const parsed = await parseJson(request, Schema);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const tenant = await findTenantById(result.auth.user.tenantId);
  if (!tenant) return NextResponse.json({ error: "Estabelecimento não encontrado." }, { status: 404 });

  const capabilities = PLAN_SETTINGS_CAPABILITIES[tenant.plan];
  if (parsed.data.remindersEnabled && !capabilities.whatsapp_reminders_enabled) {
    return NextResponse.json({
      error: "Os lembretes por WhatsApp estão disponíveis em todos os planos.",
      code: "PLAN_FEATURE_LOCKED",
    }, { status: 403 });
  }
  if (parsed.data.reminderWindow === "DOUBLE_STEP" && !capabilities.reminder_window) {
    return NextResponse.json({
      error: "A régua de lembretes está disponível em todos os planos.",
      code: "PLAN_FEATURE_LOCKED",
    }, { status: 403 });
  }
  if ((parsed.data.postServiceMessageEnabled || parsed.data.googleReviewPromptEnabled) && !parsed.data.googleReviewUrl) {
    return NextResponse.json({ error: "Configure o link de avaliação do Google Maps antes de ativar o convite." }, { status: 400 });
  }
  if (parsed.data.reengagementEnabled && !capabilities.whatsapp_reengagement_enabled) {
    return NextResponse.json({
      error: "O retorno automático está disponível em todos os planos, respeitando a cota mensal de mensagens.",
      code: "PLAN_FEATURE_LOCKED",
    }, { status: 403 });
  }

  const templates = Object.fromEntries(
    Object.entries(parsed.data.templates).map(([key, template]) => [key, normalizeWhatsAppTemplate(template)])
  );
  const postServiceDelayHours = parsed.data.postServiceDelayHours;
  if (parsed.data.messageTemplate) templates.reengagement = normalizeWhatsAppTemplate(parsed.data.messageTemplate);

  for (const key of TEMPLATE_KEYS) {
    const template = templates[key];
    const label = TEMPLATE_DEFINITIONS.find((definition) => definition.key === key)?.label || "mensagem";
    if (typeof template !== "string") {
      return NextResponse.json({ error: `Preencha a mensagem de ${label.toLowerCase()}.` }, { status: 400 });
    }
    const unknown = findUnknownVariables(template);
    if (unknown.length > 0) {
      return NextResponse.json({
        error: `A mensagem de ${label.toLowerCase()} contém campos não reconhecidos: ${unknown.map((name) => `{{${name}}}`).join(", ")}. Confira os campos disponíveis e tente novamente.`,
        code: "UNKNOWN_TEMPLATE_VARIABLE",
      }, { status: 400 });
    }
  }

  const client = await pool!.connect();
  try {
    await client.query("BEGIN");

    await client.query(
      `INSERT INTO tenant_settings (
         tenant_id, whatsapp_reminders_enabled, reminder_hours, reminder_window,
         post_service_message_enabled, post_service_delay_hours, whatsapp_reengagement_enabled, google_review_url, google_review_prompt_enabled, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW())
       ON CONFLICT (tenant_id) DO UPDATE SET
         whatsapp_reminders_enabled = EXCLUDED.whatsapp_reminders_enabled,
         reminder_hours = EXCLUDED.reminder_hours,
         reminder_window = EXCLUDED.reminder_window,
         post_service_message_enabled = EXCLUDED.post_service_message_enabled,
         post_service_delay_hours = EXCLUDED.post_service_delay_hours,
         whatsapp_reengagement_enabled = EXCLUDED.whatsapp_reengagement_enabled,
         google_review_url = EXCLUDED.google_review_url,
         google_review_prompt_enabled = EXCLUDED.google_review_prompt_enabled,
         updated_at = NOW()`,
      [
        tenant.id,
        parsed.data.remindersEnabled,
        parsed.data.reminderHours,
        parsed.data.reminderWindow,
        parsed.data.postServiceMessageEnabled,
        postServiceDelayHours,
        parsed.data.reengagementEnabled,
        parsed.data.googleReviewUrl || null,
        parsed.data.googleReviewPromptEnabled,
      ]
    );

    for (const key of TEMPLATE_KEYS) {
      await client.query(
        `INSERT INTO whatsapp_message_templates (tenant_id, message_type, template, updated_at)
         VALUES ($1,$2,$3,NOW())
         ON CONFLICT (tenant_id, message_type)
         DO UPDATE SET template=EXCLUDED.template, updated_at=NOW()`,
        [tenant.id, key, templates[key]]
      );
    }

    // Mantém a configuração legada do reengajamento compatível.
    await client.query(
      `INSERT INTO whatsapp_reengagement_settings
         (tenant_id, enabled, inactive_days, cooldown_days, message_template, updated_at)
       VALUES ($1,$2,$3,$4,$5,NOW())
       ON CONFLICT (tenant_id) DO UPDATE SET
         enabled = EXCLUDED.enabled,
         inactive_days = EXCLUDED.inactive_days,
         cooldown_days = EXCLUDED.cooldown_days,
         message_template = EXCLUDED.message_template,
         updated_at = NOW()`,
      [
        tenant.id,
        parsed.data.reengagementEnabled,
        parsed.data.inactiveDays,
        parsed.data.cooldownDays,
        templates.reengagement,
      ]
    );

    await client.query(
      `UPDATE tenants
          SET reminder_hours = $2, updated_at = NOW()
        WHERE id = $1`,
      [tenant.id, parsed.data.reminderHours]
    );

    await client.query(
      `UPDATE appointments
          SET reminder_due_at = CASE
            WHEN $2::boolean
              AND status = 'confirmed'
              AND reminder_sent = false
              THEN start_at - ($3::integer * INTERVAL '1 hour')
            WHEN NOT $2::boolean THEN NULL
            ELSE reminder_due_at
          END,
          reminder_lock_at = CASE WHEN NOT $2::boolean THEN NULL ELSE reminder_lock_at END,
          last_reminder_status = CASE WHEN NOT $2::boolean THEN NULL ELSE last_reminder_status END,
          reminder_24h_sent = CASE WHEN $2::boolean AND $4::text = 'DOUBLE_STEP' THEN reminder_24h_sent ELSE false END,
          reminder_24h_sent_at = CASE WHEN $2::boolean AND $4::text = 'DOUBLE_STEP' THEN reminder_24h_sent_at ELSE NULL END,
          updated_at = NOW()
        WHERE tenant_id = $1
          AND status = 'confirmed'
          AND start_at > NOW()`,
      [tenant.id, parsed.data.remindersEnabled, parsed.data.reminderHours, parsed.data.reminderWindow]
    );

    await client.query("COMMIT");

    return NextResponse.json({
      success: true,
      message: "Configurações e mensagens do WhatsApp salvas.",
    });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("[whatsapp settings]", error);
    return NextResponse.json({ error: "Não foi possível salvar as configurações do WhatsApp." }, { status: 500 });
  } finally {
    client.release();
  }
}
