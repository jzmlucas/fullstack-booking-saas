import { parseJson } from "@/lib/api-validation";
import { writeAuditLog } from "@/lib/audit";
import { requireAuth } from "@/lib/auth";
import { db, pool } from "@/lib/db";
import {
  enforceRateLimit,
  RATE_LIMITS,
  rateLimitDimensions,
  rateLimitResponse,
} from "@/lib/rate-limit";
import { SettingsSchema } from "@/lib/schemas";
import { findTenantById } from "@/lib/server-data";
import {
  getTenantSettings,
  PLAN_SETTINGS_CAPABILITIES,
} from "@/lib/tenant-settings";
import { THEME_PRESETS } from "@/lib/themes";
import {
  ALLOWED_THEME_PRESETS,
  PLAN_BRANDING_CAPABILITIES,
  TenantBusinessHour,
} from "@/lib/types";
import { isValidSlug, publicApiErrorMessage } from "@/lib/utils";
import { NextRequest, NextResponse } from "next/server";
import { GENERAL_TENANT_SETTING_KEYS, extractGeneralTenantSettings, publicSettings, validateBusinessHours } from "@/lib/panel-settings-rules";

async function readBusinessHours(tenantId: string) {
  if (pool) {
    const { rows } = await pool.query(
      `SELECT id, tenant_id, day_of_week, is_open,
              to_char(open_time, 'HH24:MI') AS open_time,
              to_char(close_time, 'HH24:MI') AS close_time,
              to_char(break_start_time, 'HH24:MI') AS break_start_time,
              to_char(break_end_time, 'HH24:MI') AS break_end_time
         FROM tenant_business_hours
        WHERE tenant_id = $1
        ORDER BY day_of_week`,
      [tenantId]
    );

    return rows;
  }

  return db.tenantBusinessHours
    .filter((h) => h.tenant_id === tenantId)
    .sort((a, b) => a.day_of_week - b.day_of_week);
}

export async function GET(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"]);

  if ("errorResponse" in auth) {
    return auth.errorResponse;
  }

  const rate = await enforceRateLimit(
    request,
    RATE_LIMITS.panelRead,
    rateLimitDimensions(
      request,
      { type: "user", value: auth.user.id },
      { type: "tenant", value: auth.user.tenantId }
    )
  );

  if (!rate.allowed) {
    return rateLimitResponse(rate);
  }

  const tenant = await findTenantById(auth.user.tenantId);

  if (!tenant) {
    return NextResponse.json(
      { error: "Estabelecimento não encontrado" },
      { status: 404 }
    );
  }

  const [businessHours, settings] = await Promise.all([
    readBusinessHours(tenant.id),
    getTenantSettings(tenant.id, tenant.plan),
  ]);

  return NextResponse.json({
    tenant,
    businessHours,
    tenantSettings: publicSettings(settings),
    plan: {
      id: tenant.plan,
      capabilities: PLAN_SETTINGS_CAPABILITIES[tenant.plan],
    },
  });
}

export async function PUT(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"]);

  if ("errorResponse" in auth) {
    return auth.errorResponse;
  }

  const rate = await enforceRateLimit(
    request,
    RATE_LIMITS.panelWrite,
    rateLimitDimensions(
      request,
      { type: "user", value: auth.user.id },
      { type: "tenant", value: auth.user.tenantId }
    )
  );

  if (!rate.allowed) {
    return rateLimitResponse(rate);
  }

  try {
    const parsed = await parseJson(request, SettingsSchema);

    if (!parsed.ok) {
      return NextResponse.json(
        { error: parsed.error },
        { status: 400 }
      );
    }

    const {
      name,
      slug,
      slot_step_minutes,
      min_lead_hours,
      max_lead_days,
      description,
      address_postal_code,
      address_street,
      address_number,
      address_complement,
      address_neighborhood,
      address_city,
      address_state,
      address_latitude,
      address_longitude,
      primary_color,
      theme_preset,
      public_display_name,
      businessHours,
    } = parsed.data;

    const effectiveTenantId = auth.user.tenantId;

    const tenant = await findTenantById(effectiveTenantId);

    if (!tenant) {
      return NextResponse.json(
        { error: "Estabelecimento não encontrado" },
        { status: 404 }
      );
    }

    const branding = PLAN_BRANDING_CAPABILITIES[tenant.plan];
    const capabilities = PLAN_SETTINGS_CAPABILITIES[tenant.plan];

    const currentSettings = await getTenantSettings(
      tenant.id,
      tenant.plan
    );

    /**
     * Só aceitamos as configurações gerais e o convite de avaliação
     * pós-agendamento; automações e templates de WhatsApp são ignorados.
     */
    const tenantSettings = extractGeneralTenantSettings(
      parsed.data.tenantSettings,
      currentSettings
    );

    /**
     * Uma configuração bloqueada pelo plano nunca pode ser forçada
     * pelo cliente.
     *
     * O valor efetivo permanece igual ao valor atual.
     */
    for (const key of GENERAL_TENANT_SETTING_KEYS) {
      if (
        !capabilities[key] &&
        tenantSettings[key] !== currentSettings[key]
      ) {
        tenantSettings[key] = currentSettings[key];
      }
    }

    if (
      tenantSettings.require_customer_email &&
      !tenantSettings.collect_customer_email
    ) {
      return NextResponse.json(
        {
          error:
            "Para exigir e-mail, ative também a coleta de e-mail.",
        },
        { status: 400 }
      );
    }

    if ((currentSettings.post_service_message_enabled || tenantSettings.google_review_prompt_enabled) && !tenantSettings.google_review_url?.trim()) {
      return NextResponse.json(
        { error: "O convite de avaliação ativo usa este link. Desative-o antes de remover o endereço do Google Maps." },
        { status: 400 }
      );
    }

    const requestedTheme =
      theme_preset ||
      tenant.theme_preset ||
      "default-green";

    if (
      !ALLOWED_THEME_PRESETS.includes(
        requestedTheme as (typeof ALLOWED_THEME_PRESETS)[number]
      )
    ) {
      return NextResponse.json(
        {
          error:
            "Paleta de cores inválida. Escolha uma paleta disponível.",
        },
        { status: 400 }
      );
    }

    if (
      !branding.themePresets &&
      (theme_preset || primary_color) &&
      (
        requestedTheme !== "default-green" ||
        primary_color?.toLowerCase() !== "#71e587"
      )
    ) {
      return NextResponse.json(
        {
          error:
            "A personalização de cores está disponível em todos os planos.",
          code: "PLAN_FEATURE_LOCKED",
        },
        { status: 403 }
      );
    }

    if (
      !branding.customPublicName &&
      public_display_name &&
      public_display_name.trim() !== tenant.name.trim()
    ) {
      return NextResponse.json(
        {
          error:
            "O nome público personalizado está disponível em todos os planos.",
          code: "PLAN_FEATURE_LOCKED",
        },
        { status: 403 }
      );
    }

    const publicName = branding.customPublicName
      ? public_display_name?.trim() || null
      : null;

    const selectedTheme = branding.themePresets
      ? THEME_PRESETS.find(
          (preset) => preset.id === requestedTheme
        )!
      : THEME_PRESETS.find(
          (preset) => preset.id === "default-green"
        )!;

    const effectivePrimaryColor = selectedTheme.primaryColor;
    const effectiveThemePreset = selectedTheme.id;

    if (slug && slug !== tenant.slug) {
      if (!branding.customSlug) {
        return NextResponse.json(
          {
            error:
              "A alteração do endereço da página está disponível em todos os planos.",
            code: "PLAN_FEATURE_LOCKED",
          },
          { status: 403 }
        );
      }

      const slugCheck = isValidSlug(slug);

      if (!slugCheck.valid) {
        return NextResponse.json(
          { error: slugCheck.error },
          { status: 400 }
        );
      }

      if (pool) {
        const { rowCount } = await pool.query(
          `SELECT 1
             FROM tenants t
            WHERE t.slug = $1
              AND t.id <> $2

           UNION ALL

           SELECT 1
             FROM tenant_slug_history h
            WHERE h.slug = $1
              AND h.tenant_id <> $2

           LIMIT 1`,
          [slug, tenant.id]
        );

        if (rowCount) {
          return NextResponse.json(
            {
              error:
                "Este endereço já está em uso por outro estabelecimento.",
            },
            { status: 409 }
          );
        }
      } else if (
        db.tenants.some(
          (t) =>
            t.slug === slug &&
            t.id !== tenant.id
        ) ||
        db.tenantSlugHistory.some(
          (h) =>
            h.slug === slug &&
            h.tenant_id !== tenant.id
        )
      ) {
        return NextResponse.json(
          {
            error:
              "Este endereço já está em uso por outro estabelecimento.",
          },
          { status: 409 }
        );
      }
    }

    if (Array.isArray(businessHours)) {
      const validationError = validateBusinessHours(
        businessHours as TenantBusinessHour[]
      );

      if (validationError) {
        return NextResponse.json(
          { error: validationError },
          { status: 400 }
        );
      }
    }

    const addressValues = [address_postal_code, address_street, address_number, address_neighborhood, address_city, address_state];
    if (addressValues.some((value) => value != null && String(value).trim()) && addressValues.some((value) => value == null || !String(value).trim())) {
      return NextResponse.json({ error: "Preencha CEP, rua, número, bairro, cidade e estado para cadastrar o endereço." }, { status: 400 });
    }
    if ((address_latitude == null) !== (address_longitude == null)) {
      return NextResponse.json({ error: "A localização precisa ter latitude e longitude." }, { status: 400 });
    }

    if (
      ![15, 30].includes(
        Number(slot_step_minutes)
      )
    ) {
      return NextResponse.json(
        {
          error:
            "A grade deve usar intervalos de 15 ou 30 minutos.",
        },
        { status: 400 }
      );
    }

    if (
      Number(min_lead_hours) < 0 ||
      Number(max_lead_days) < 1 ||
      Number(max_lead_days) <
        Number(min_lead_hours) / 24
    ) {
      return NextResponse.json(
        {
          error:
            "Janela de antecedência inválida.",
        },
        { status: 400 }
      );
    }

    const oldSettings = publicSettings(currentSettings);

    const oldBusinessHours = Array.isArray(
      businessHours
    )
      ? await readBusinessHours(effectiveTenantId)
      : null;

    if (pool) {
      const client = await pool.connect();

      try {
        await client.query("BEGIN");

        if (slug && slug !== tenant.slug) {
          await client.query(
            `INSERT INTO tenant_slug_history
              (tenant_id, slug)
             VALUES ($1, $2)
             ON CONFLICT (slug) DO NOTHING`,
            [
              effectiveTenantId,
              tenant.slug,
            ]
          );
        }

        const updated = await client.query(
          `UPDATE tenants
              SET name = COALESCE($2, name),
                  slug = COALESCE($3, slug),
                  description = $4,
                  public_display_name = $5,
                  slot_step_minutes = $6,
                  min_lead_hours = $7,
                  max_lead_days = $8,
                  primary_color = $9,
                  theme_preset = $10,
                  address_postal_code = $11,
                  address_street = $12,
                  address_number = $13,
                  address_complement = $14,
                  address_neighborhood = $15,
                  address_city = $16,
                  address_state = $17,
                  address_latitude = $18,
                  address_longitude = $19,
                  updated_at = NOW()
            WHERE id = $1
            RETURNING
              id,
              slug,
              name,
              description,
              logo_url,
              public_display_name,
              public_logo_updated_at,
              primary_color,
              theme_preset,
              address_postal_code, address_street, address_number, address_complement,
              address_neighborhood, address_city, address_state, address_latitude, address_longitude,
              timezone,
              plan,
              subscription_status,
              slot_step_minutes,
              min_lead_hours,
              max_lead_days,
              trial_ends_at,
              created_at,
              updated_at`,
          [
            effectiveTenantId,
            name ?? null,
            slug ?? null,
            description ?? null,
            publicName,
            Number(slot_step_minutes),
            Number(min_lead_hours),
            Number(max_lead_days),
            effectivePrimaryColor,
            effectiveThemePreset,
            address_postal_code || null,
            address_street?.trim() || null,
            address_number?.trim() || null,
            address_complement?.trim() || null,
            address_neighborhood?.trim() || null,
            address_city?.trim() || null,
            address_state || null,
            address_latitude ?? null,
            address_longitude ?? null,
          ]
        );

        /**
         * SOMENTE as configurações gerais são persistidas aqui.
         *
         * Nenhuma configuração de WhatsApp é alterada nesta rota.
         */
        await client.query(
          `INSERT INTO tenant_settings (
             tenant_id,
             online_booking_enabled,
             show_prices_publicly,
             show_professional_bios,
             allow_customer_cancellation,
             allow_customer_reschedule,
             collect_customer_email,
             require_customer_email,
             google_review_prompt_enabled,
             google_review_url,
             updated_at
           )
           VALUES (
             $1,$2,$3,$4,$5,$6,$7,$8,$9,NULLIF($10,''),NOW()
           )
           ON CONFLICT (tenant_id)
           DO UPDATE SET
             online_booking_enabled =
               EXCLUDED.online_booking_enabled,

             show_prices_publicly =
               EXCLUDED.show_prices_publicly,

             show_professional_bios =
               EXCLUDED.show_professional_bios,

             allow_customer_cancellation =
               EXCLUDED.allow_customer_cancellation,

             allow_customer_reschedule =
               EXCLUDED.allow_customer_reschedule,

             collect_customer_email =
               EXCLUDED.collect_customer_email,

             require_customer_email =
               EXCLUDED.require_customer_email,

             google_review_prompt_enabled =
               EXCLUDED.google_review_prompt_enabled,

             google_review_url =
               EXCLUDED.google_review_url,

             updated_at = NOW()`,
          [
            effectiveTenantId,
            tenantSettings.online_booking_enabled,
            tenantSettings.show_prices_publicly,
            tenantSettings.show_professional_bios,
            tenantSettings.allow_customer_cancellation,
            tenantSettings.allow_customer_reschedule,
            tenantSettings.collect_customer_email,
            tenantSettings.require_customer_email,
            tenantSettings.google_review_prompt_enabled,
            tenantSettings.google_review_url || "",
          ]
        );

        if (Array.isArray(businessHours)) {
          /**
           * PUT representa o estado completo da semana.
           *
           * Dias removidos precisam ser removidos do banco.
           */
          await client.query(
            `DELETE FROM tenant_business_hours
              WHERE tenant_id = $1`,
            [effectiveTenantId]
          );

          for (
            const hour of businessHours as TenantBusinessHour[]
          ) {
            await client.query(
              `INSERT INTO tenant_business_hours
                (
                  tenant_id,
                  day_of_week,
                  is_open,
                  open_time,
                  close_time,
                  break_start_time,
                  break_end_time
                )
               VALUES ($1,$2,$3,$4,$5,$6,$7)`,
              [
                effectiveTenantId,
                hour.day_of_week,
                hour.is_open,
                hour.open_time,
                hour.close_time,
                hour.break_start_time || null,
                hour.break_end_time || null,
              ]
            );
          }
        }

        await client.query("COMMIT");

        const [hours, settings] =
          await Promise.all([
            readBusinessHours(
              effectiveTenantId
            ),
            getTenantSettings(
              effectiveTenantId,
              tenant.plan
            ),
          ]);

        const newSettings =
          publicSettings(settings);

        await writeAuditLog({
          tenantId: effectiveTenantId,
          actorId: auth.user.id,
          action: "SETTINGS_UPDATED",
          entityType: "tenant_settings",
          entityId: effectiveTenantId,
          previousState: oldSettings,
          newState: newSettings,
        });

        if (Array.isArray(businessHours)) {
          await writeAuditLog({
            tenantId: effectiveTenantId,
            actorId: auth.user.id,
            action: "BUSINESS_HOURS_UPDATED",
            entityType:
              "tenant_business_hours",
            entityId: effectiveTenantId,
            previousState: {
              businessHours:
                oldBusinessHours,
            },
            newState: {
              businessHours: hours,
            },
          });
        }

        return NextResponse.json({
          success: true,
          tenant: updated.rows[0],
          businessHours: hours,
          tenantSettings: newSettings,
          plan: {
            id: tenant.plan,
            capabilities,
          },
        });
      } catch (err) {
        await client
          .query("ROLLBACK")
          .catch(() => {});

        throw err;
      } finally {
        client.release();
      }
    }

    /**
     * Fallback para o armazenamento em memória.
     */
    const memoryTenant = db.tenants.find(
      (t) => t.id === effectiveTenantId
    )!;

    if (
      slug &&
      slug !== memoryTenant.slug
    ) {
      db.tenantSlugHistory.push({
        id: `tsh-${effectiveTenantId}-${Date.now()}`,
        tenant_id: effectiveTenantId,
        slug: memoryTenant.slug,
        created_at:
          new Date().toISOString(),
      });
    }

    Object.assign(memoryTenant, {
      name:
        name ?? memoryTenant.name,

      slug:
        slug ?? memoryTenant.slug,

      description:
        description ??
        memoryTenant.description,

      address_postal_code: address_postal_code || null,
      address_street: address_street?.trim() || null,
      address_number: address_number?.trim() || null,
      address_complement: address_complement?.trim() || null,
      address_neighborhood: address_neighborhood?.trim() || null,
      address_city: address_city?.trim() || null,
      address_state: address_state || null,
      address_latitude: address_latitude ?? null,
      address_longitude: address_longitude ?? null,

      public_display_name:
        publicName ?? undefined,

      slot_step_minutes:
        Number(slot_step_minutes),

      min_lead_hours:
        Number(min_lead_hours),

      max_lead_days:
        Number(max_lead_days),

      primary_color:
        effectivePrimaryColor,

      theme_preset:
        effectiveThemePreset,

      updated_at:
        new Date().toISOString(),
    });

    const settingsStore = (
      db as any
    ).tenantSettings as Array<
      Record<string, any>
    >;

    const existing = settingsStore.find(
      (s) =>
        s.tenant_id === effectiveTenantId
    );

    const before = existing
      ? { ...existing }
      : {
          tenant_id:
            effectiveTenantId,
        };

    const now =
      new Date().toISOString();

    /**
     * No fallback em memória também usamos
     * somente as configurações gerais.
     *
     * Configurações de WhatsApp existentes
     * permanecem intactas.
     */
    const next = {
      ...currentSettings,
      ...tenantSettings,
      tenant_id:
        effectiveTenantId,
      updated_at: now,
      created_at:
        existing?.created_at || now,
    };

    if (existing) {
      Object.assign(
        existing,
        next
      );
    } else {
      settingsStore.push(next);
    }

    if (Array.isArray(businessHours)) {
      db.tenantBusinessHours =
        db.tenantBusinessHours.filter(
          (h) =>
            h.tenant_id !==
            effectiveTenantId
        );

      db.tenantBusinessHours.push(
        ...(
          businessHours as TenantBusinessHour[]
        ).map((h) => ({
          ...h,
          tenant_id:
            effectiveTenantId,
          id:
            h.id ||
            `tbh-${effectiveTenantId}-${h.day_of_week}`,
        }))
      );
    }

    const hours =
      await readBusinessHours(
        effectiveTenantId
      );

    await writeAuditLog({
      tenantId: effectiveTenantId,
      actorId: auth.user.id,
      action: "SETTINGS_UPDATED",
      entityType:
        "tenant_settings",
      entityId:
        effectiveTenantId,
      previousState: before,
      newState: next,
    });

    return NextResponse.json({
      success: true,
      tenant: memoryTenant,
      businessHours: hours,
      tenantSettings:
        publicSettings(next as any),
      plan: {
        id: tenant.plan,
        capabilities,
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      {
        error: publicApiErrorMessage(
          err,
          "Não foi possível salvar as configurações."
        ),
      },
      { status: 500 }
    );
  }
}
