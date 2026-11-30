import bcrypt from "bcryptjs";
import { NextRequest, NextResponse } from "next/server";

import { parseJson } from "@/lib/api-validation";
import { consumeAuthRateLimit } from "@/lib/auth-rate-limit";
import { pool } from "@/lib/db";
import {
  IS_DEVELOPMENT_RUNTIME,
  IS_PRODUCTION_RUNTIME,
} from "@/lib/runtime-env";
import {
  isValidCpfCnpj,
  normalizeCpfCnpj,
} from "@/lib/document";
import { sendVerificationEmail } from "@/lib/email";
import {
  turnstileSiteKey,
  verifyTurnstile,
} from "@/lib/hold-protection";
import {
  clientIpFrom,
  createOpaqueToken,
  hashToken,
  securityHeaders,
} from "@/lib/security";
import { isValidSlug } from "@/lib/utils";
import { RegisterSchema, TERMS_VERSION, PRIVACY_VERSION } from "@/lib/registration-schema";

/**
 * ============================================================================
 * CONFIGURAÇÃO DO AMBIENTE
 * ============================================================================
 */

const IS_PRODUCTION = IS_PRODUCTION_RUNTIME;
const IS_DEVELOPMENT = IS_DEVELOPMENT_RUNTIME;

/**
 * Rate limit específico para cadastro.
 *
 * Produção:
 *   5 tentativas / 15 minutos / IP
 *
 * Desenvolvimento:
 *   50 tentativas / 15 minutos / IP
 */
const REGISTER_RATE_LIMIT = IS_PRODUCTION ? 5 : 50;

/**
 * Versões legais.
 *
 * Quando os documentos legais mudarem, altere estas versões.
 */
/**
 * ============================================================================
 * HELPERS
 * ============================================================================
 */

function jsonError(
  message: string,
  status: number,
  extra?: Record<string, unknown>,
  headers?: Record<string, string>,
) {
  return securityHeaders(
    NextResponse.json(
      {
        error: message,
        ...extra,
      },
      {
        status,
        headers,
      },
    ),
  );
}

/**
 * Evita que valores potencialmente inesperados sejam usados
 * diretamente como identificadores de rate limit.
 */
function normalizeIpForSecurity(
  request: NextRequest,
): string {
  const detectedIp = clientIpFrom(request);

  if (
    typeof detectedIp === "string" &&
    detectedIp.trim().length > 0
  ) {
    return detectedIp.trim();
  }

  /**
   * Não usamos "undefined" ou string vazia.
   *
   * Isso mantém o contrato de clientIpFrom() compatível com
   * funções que exigem string.
   *
   * Em condições normais, esse fallback não deve ser utilizado.
   */
  return "unknown";
}

/**
 * ============================================================================
 * POST /api/cadastro
 * ============================================================================
 */

export async function POST(request: NextRequest) {
  /**
   * --------------------------------------------------------------------------
   * 1. DATABASE
   * --------------------------------------------------------------------------
   */

  if (!pool) {
    return jsonError(
      "Não foi possível criar sua conta agora. Tente novamente em instantes.",
      503,
      {
        code: "DATABASE_UNAVAILABLE",
      },
    );
  }

  /**
   * --------------------------------------------------------------------------
   * 2. IP
   * --------------------------------------------------------------------------
   *
   * Normalizamos uma única vez e usamos o mesmo valor durante toda
   * a requisição.
   */
  const ip = normalizeIpForSecurity(request);

  /**
   * --------------------------------------------------------------------------
   * 3. PARSE / VALIDAÇÃO DO BODY
   * --------------------------------------------------------------------------
   *
   * É propositalmente feito antes do rate limit.
   *
   * JSON inválido ou formulário quebrado não deve consumir uma
   * tentativa válida de cadastro.
   */

  const parsed = await parseJson(
    request,
    RegisterSchema,
  );

  if (!parsed.ok) {
    return jsonError(
      parsed.error,
      400,
      {
        code: "INVALID_REQUEST",
      },
    );
  }

  const {
    name,
    slug,
    ownerName,
    email,
    password,
    phone,
    plan,
    billingCycle,
    turnstileToken,
  } = parsed.data;

  /**
   * --------------------------------------------------------------------------
   * 4. NORMALIZAÇÃO
   * --------------------------------------------------------------------------
   */

  const normalizedEmail = email
    .trim()
    .toLowerCase();

  const normalizedSlug = slug
    .trim()
    .toLowerCase();

  const normalizedOwnerName = ownerName
    .trim();

  const normalizedName = name
    .trim();

  const document = normalizeCpfCnpj(
    parsed.data.document,
  );

  const normalizedPhone = phone
    ? phone.replace(/\D/g, "")
    : null;

  /**
   * --------------------------------------------------------------------------
   * 5. DOCUMENTO
   * --------------------------------------------------------------------------
   */

  if (!isValidCpfCnpj(document)) {
    return jsonError(
      "Informe um CPF ou CNPJ válido.",
      422,
      {
        code: "INVALID_DOCUMENT",
      },
    );
  }

  /**
   * --------------------------------------------------------------------------
   * 6. SLUG
   * --------------------------------------------------------------------------
   */

  const slugCheck = isValidSlug(
    normalizedSlug,
  );

  if (!slugCheck.valid) {
    return jsonError(
      slugCheck.error ?? "Endereço inválido.",
      400,
      {
        code: "INVALID_SLUG",
      },
    );
  }

  /**
   * --------------------------------------------------------------------------
   * 7. RATE LIMIT
   * --------------------------------------------------------------------------
   *
   * A tentativa é consumida antes do bcrypt.
   *
   * Isso evita que um atacante utilize o custo do bcrypt para
   * consumir CPU do servidor.
   */

  const limits = await consumeAuthRateLimit(
    [`register-ip:${ip}`],
    REGISTER_RATE_LIMIT,
  );

  if (!limits.ok) {
    return jsonError(
      "Muitas tentativas de cadastro. Aguarde antes de tentar novamente.",
      429,
      {
        code: "RATE_LIMITED",
      },
      {
        "Retry-After": String(
          limits.retryAfterSec,
        ),
      },
    );
  }

  /**
   * --------------------------------------------------------------------------
   * 8. TURNSTILE
   * --------------------------------------------------------------------------
   *
   * Desenvolvimento:
   *   - pode funcionar sem Turnstile;
   *   - se as duas chaves existirem, valida normalmente.
   *
   * Produção:
   *   - Turnstile obrigatório;
   *   - configuração incompleta = fail closed.
   */

  const turnstilePublicKey =
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || "";

  const turnstileSecretKey =
    process.env.TURNSTILE_SECRET_KEY?.trim() || "";

  const turnstileConfigured =
    Boolean(turnstilePublicKey) &&
    Boolean(turnstileSecretKey);

  /**
   * Produção sem Turnstile corretamente configurado.
   */
  if (
    IS_PRODUCTION &&
    !turnstileConfigured
  ) {
    console.error(
      "[cadastro] Turnstile não está configurado corretamente em produção.",
    );

    return jsonError(
      "O cadastro está temporariamente indisponível. Tente novamente mais tarde.",
      503,
      {
        code: "ANTI_ABUSE_NOT_CONFIGURED",
      },
    );
  }

  /**
   * Se Turnstile estiver configurado, validamos.
   *
   * IMPORTANTE:
   *
   * O segundo argumento agora é sempre string.
   */
  if (turnstileConfigured) {
    const turnstile = await verifyTurnstile(
      turnstileToken || "",
      ip,
      "register",
    );

    if (
      !turnstile.enabled ||
      !turnstile.valid
    ) {
      console.warn(
        "[cadastro] Turnstile recusado:",
        "reason" in turnstile
          ? turnstile.reason
          : "disabled",
      );

      return jsonError(
        "Confirme a verificação antiabuso para continuar.",
        403,
        {
          code: "CAPTCHA_REQUIRED",
          turnstileSiteKey:
            turnstileSiteKey(),
        },
      );
    }
  } else if (!IS_DEVELOPMENT) {
    /**
     * Fail closed para staging/outros ambientes.
     *
     * Somente development pode funcionar sem Turnstile.
     */
    console.error(
      "[cadastro] Turnstile ausente fora do ambiente de desenvolvimento.",
    );

    return jsonError(
      "O cadastro está temporariamente indisponível. Tente novamente mais tarde.",
      503,
      {
        code: "ANTI_ABUSE_NOT_CONFIGURED",
      },
    );
  }

  /**
   * --------------------------------------------------------------------------
   * 9. PROTEÇÃO CONTRA MÚLTIPLOS TRIALS POR TELEFONE
   * --------------------------------------------------------------------------
   */

  if (normalizedPhone) {
    const {
      rows: recentTrials,
    } = await pool.query(
      `
        SELECT COUNT(*)::int AS count
        FROM tenants
        WHERE regexp_replace(
          COALESCE(contact_phone, ''),
          '[^0-9]',
          '',
          'g'
        ) = $1
          AND created_at >= NOW() - INTERVAL '90 days'
          AND subscription_status IN (
            'trialing',
            'canceled',
            'suspended'
          )
      `,
      [normalizedPhone],
    );

    if (
      Number(
        recentTrials[0]?.count || 0,
      ) >= 3
    ) {
      return jsonError(
        "Não foi possível criar a conta com esses dados.",
        400,
        {
          code: "TRIAL_LIMIT_REACHED",
        },
      );
    }
  }

  /**
   * --------------------------------------------------------------------------
   * 10. PROTEÇÃO DO BCRYPT
   * --------------------------------------------------------------------------
   *
   * bcrypt possui limite efetivo de 72 bytes.
   */

  if (
    Buffer.byteLength(
      password,
      "utf8",
    ) > 72
  ) {
    return jsonError(
      "A senha é longa demais. Use no máximo 72 bytes.",
      400,
      {
        code: "PASSWORD_TOO_LONG",
      },
    );
  }

  /**
   * --------------------------------------------------------------------------
   * 11. SENHAS ÓBVIAS
   * --------------------------------------------------------------------------
   */

  const weakPasswords = new Set([
    "123456789012",
    "1234567890123",
    "password1234",
    "qwertyuiop12",
    "admin12345678",
    "senha12345678",
  ]);

  const normalizedPassword =
    password.trim().toLowerCase();

  if (
    weakPasswords.has(
      normalizedPassword,
    ) ||
    normalizedPassword ===
      normalizedEmail ||
    normalizedPassword ===
      normalizedOwnerName.toLowerCase() ||
    normalizedPassword ===
      normalizedName.toLowerCase()
  ) {
    return jsonError(
      "Escolha uma senha mais exclusiva e difícil de adivinhar.",
      400,
      {
        code: "WEAK_PASSWORD",
      },
    );
  }

  /**
   * --------------------------------------------------------------------------
   * 12. BCRYPT
   * --------------------------------------------------------------------------
   *
   * O rate limit já foi aplicado antes desta operação.
   */

  const passwordHash =
    await bcrypt.hash(
      password,
      12,
    );

  /**
   * --------------------------------------------------------------------------
   * 13. TRANSAÇÃO
   * --------------------------------------------------------------------------
   */

  const client =
    await pool.connect();

  let verificationToken = "";

  let transactionStarted = false;

  try {
    await client.query("BEGIN");

    transactionStarted = true;

    /**
     * Locks transacionais.
     *
     * E-mail
     * Slug
     * Documento
     *
     * Isso reduz condições de corrida entre requisições simultâneas.
     */

    await client.query(
      `
        SELECT pg_advisory_xact_lock(
          hashtextextended($1, 0)
        )
      `,
      [
        `register:${normalizedEmail}`,
      ],
    );

    await client.query(
      `
        SELECT pg_advisory_xact_lock(
          hashtextextended($1, 0)
        )
      `,
      [
        `register-slug:${normalizedSlug}`,
      ],
    );

    await client.query(
      `
        SELECT pg_advisory_xact_lock(
          hashtextextended($1, 0)
        )
      `,
      [
        `register-document:${document}`,
      ],
    );

    /**
     * ------------------------------------------------------------------------
     * 14. E-MAIL EXISTENTE
     * ------------------------------------------------------------------------
     */

    const {
      rows: existingEmail,
    } = await client.query(
      `
        SELECT 1
        FROM account_users
        WHERE LOWER(email) = $1
        LIMIT 1
      `,
      [normalizedEmail],
    );

    if (existingEmail[0]) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return jsonError(
        "Não foi possível criar a conta com esses dados.",
        400,
        {
          code: "REGISTRATION_UNAVAILABLE",
        },
      );
    }

    /**
     * ------------------------------------------------------------------------
     * 15. SLUG EXISTENTE
     * ------------------------------------------------------------------------
     */

    const {
      rows: existingSlug,
    } = await client.query(
      `
        SELECT 1
        FROM tenants
        WHERE LOWER(slug) = $1
        LIMIT 1
      `,
      [normalizedSlug],
    );

    if (existingSlug[0]) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return jsonError(
        "Não foi possível criar a conta com esses dados.",
        400,
        {
          code: "REGISTRATION_UNAVAILABLE",
        },
      );
    }

    /**
     * ------------------------------------------------------------------------
     * 16. CPF/CNPJ EXISTENTE
     * ------------------------------------------------------------------------
     */

    const {
      rows: existingDocument,
    } = await client.query(
      `
        SELECT 1
        FROM accounts
        WHERE document = $1
        LIMIT 1
      `,
      [document],
    );

    if (existingDocument[0]) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return jsonError(
        "Este CPF ou CNPJ já está vinculado a uma conta no FolhaAgenda. Entre para adicionar outro estabelecimento.",
        409,
        {
          code: "DOCUMENT_ALREADY_REGISTERED",
        },
      );
    }

    /**
     * ------------------------------------------------------------------------
     * 17. TENANT
     * ------------------------------------------------------------------------
     */

    const {
      rows: tenantRows,
    } = await client.query(
      `
        INSERT INTO tenants (
          slug,
          name,
          description,
          timezone,
          plan,
          subscription_status,
          slot_step_minutes,
          min_lead_hours,
          max_lead_days,
          primary_color,
          theme_preset,
          contact_phone,
          billing_cpf_cnpj,
          billing_cycle_preference
        )
        VALUES (
          $1,
          $2,
          $3,
          'America/Sao_Paulo',
          $5,
          'trialing',
          30,
          2,
          60,
          '#71e587',
          'default-green',
          $4,
          $6,
          $7
        )
        RETURNING
          id,
          slug,
          name,
          description,
          logo_url,
          primary_color,
          theme_preset,
          timezone,
          plan,
          subscription_status,
          slot_step_minutes,
          min_lead_hours,
          max_lead_days,
          trial_ends_at,
          created_at,
          updated_at
      `,
      [
        normalizedSlug,
        normalizedName,
        `Agendamentos online para ${normalizedName}`,
        normalizedPhone || null,
        plan,
        document,
        billingCycle,
      ],
    );

    const tenant =
      tenantRows[0];

    /**
     * ------------------------------------------------------------------------
     * 18. CICLO DA ASSINATURA
     * ------------------------------------------------------------------------
     */

    const cycleStart =
      new Date();

    const cycleEnd =
      new Date(cycleStart);

    cycleEnd.setMonth(
      cycleEnd.getMonth() + 1,
    );

    await client.query(
      `
        UPDATE tenants
        SET
          subscription_started_at = $2,
          cycle_started_at = $2,
          cycle_ends_at = $3
        WHERE id = $1
      `,
      [
        tenant.id,
        cycleStart.toISOString(),
        cycleEnd.toISOString(),
      ],
    );

    /**
     * ------------------------------------------------------------------------
     * 19. CICLO WHATSAPP
     * ------------------------------------------------------------------------
     */

    await client.query(
      `
        INSERT INTO whatsapp_message_cycles (
          tenant_id,
          plan_code,
          cycle_started_at,
          cycle_ends_at,
          limit_messages
        )
        SELECT
          $1,
          code,
          $2,
          $3,
          monthly_message_limit
        FROM whatsapp_plans
        WHERE code = $4
      `,
      [
        tenant.id,
        cycleStart.toISOString(),
        cycleEnd.toISOString(),
        plan,
      ],
    );

    /**
     * ------------------------------------------------------------------------
     * 20. HORÁRIOS PADRÃO
     * ------------------------------------------------------------------------
     */

    await client.query(
      `
        INSERT INTO tenant_business_hours (
          tenant_id,
          day_of_week,
          is_open,
          open_time,
          close_time,
          break_start_time,
          break_end_time
        )
        SELECT
          $1,
          d,
          d <> 0,
          '09:00'::time,
          '19:00'::time,
          '12:00'::time,
          '13:00'::time
        FROM generate_series(0, 6) d
      `,
      [tenant.id],
    );

    /**
     * ------------------------------------------------------------------------
     * 21. OWNER
     * ------------------------------------------------------------------------
     */

    const {
      rows: memberRows,
    } = await client.query(
      `
        INSERT INTO tenant_members (
          tenant_id,
          name,
          email,
          password_hash,
          role,
          is_active,
          email_verified,
          email_verified_at,
          password_changed_at
        )
        VALUES (
          $1,
          $2,
          $3,
          $4,
          'owner',
          true,
          false,
          NULL,
          NOW()
        )
        RETURNING
          id,
          tenant_id,
          name,
          email,
          role,
          created_at
      `,
      [
        tenant.id,
        normalizedOwnerName,
        normalizedEmail,
        passwordHash,
      ],
    );

    const owner =
      memberRows[0];

    /**
     * ------------------------------------------------------------------------
     * 22. ACEITE LEGAL
     * ------------------------------------------------------------------------
     */

    const userAgent =
      request.headers
        .get("user-agent")
        ?.slice(0, 1000) ||
      null;

    const legalSecret =
      process.env.SESSION_SECRET;

    /**
     * Em produção, SESSION_SECRET precisa existir.
     *
     * Não usamos um segredo estático conhecido como fallback.
     */
    if (
      IS_PRODUCTION &&
      !legalSecret
    ) {
      throw new Error(
        "SESSION_SECRET não configurado em produção.",
      );
    }

    const legalHashSecret =
      legalSecret ||
      "development-only-legal-acceptance";

    await client.query(
      `
        INSERT INTO legal_acceptances (
          member_id,
          terms_version,
          privacy_version,
          accepted_at,
          ip_hash,
          user_agent
        )
        VALUES (
          $1,
          $2,
          $3,
          NOW(),
          $4,
          $5
        )
      `,
      [
        owner.id,
        TERMS_VERSION,
        PRIVACY_VERSION,
        hashToken(
          `${ip}:${legalHashSecret}`,
        ),
        userAgent,
      ],
    );

    /**
     * ------------------------------------------------------------------------
     * 23. PROFISSIONAL
     * ------------------------------------------------------------------------
     */

    const {
      rows: profRows,
    } = await client.query(
      `
        INSERT INTO professionals (
          tenant_id,
          name,
          bio,
          is_active,
          has_custom_schedule,
          user_id
        )
        VALUES (
          $1,
          $2,
          'Atendimento profissional',
          true,
          false,
          $3
        )
        RETURNING
          id,
          tenant_id,
          name,
          bio,
          is_active,
          has_custom_schedule,
          created_at
      `,
      [
        tenant.id,
        normalizedOwnerName,
        owner.id,
      ],
    );

    /**
     * ------------------------------------------------------------------------
     * 24. SERVIÇO PADRÃO
     * ------------------------------------------------------------------------
     */

    const {
      rows: serviceRows,
    } = await client.query(
      `
        INSERT INTO services (
          tenant_id,
          name,
          description,
          duration_minutes,
          price_cents,
          is_active,
          version
        )
        VALUES (
          $1,
          'Atendimento Inicial',
          'Serviço padrão de agendamento',
          30,
          5000,
          true,
          1
        )
        RETURNING
          id,
          tenant_id,
          name,
          description,
          duration_minutes,
          buffer_before_minutes,
          buffer_after_minutes,
          price_cents,
          is_active,
          version,
          created_at,
          updated_at
      `,
      [tenant.id],
    );

    /**
     * ------------------------------------------------------------------------
     * 25. PROFISSIONAL <-> SERVIÇO
     * ------------------------------------------------------------------------
     */

    await client.query(
      `
        INSERT INTO professional_services (
          tenant_id,
          professional_id,
          service_id
        )
        VALUES ($1, $2, $3)
      `,
      [
        tenant.id,
        profRows[0].id,
        serviceRows[0].id,
      ],
    );

    /**
     * ------------------------------------------------------------------------
     * 26. TOKEN DE VERIFICAÇÃO
     * ------------------------------------------------------------------------
     */

    verificationToken =
      createOpaqueToken(32);

    await client.query(
      `
        INSERT INTO email_verification_tokens (
          member_id,
          token_hash,
          expires_at
        )
        VALUES (
          $1,
          $2,
          NOW() + INTERVAL '24 hours'
        )
      `,
      [
        owner.id,
        hashToken(
          verificationToken,
        ),
      ],
    );

    /**
     * ------------------------------------------------------------------------
     * 27. COMMIT
     * ------------------------------------------------------------------------
     */

    await client.query("COMMIT");

    transactionStarted = false;

    /**
     * ------------------------------------------------------------------------
     * 28. E-MAIL DE VERIFICAÇÃO
     * ------------------------------------------------------------------------
     *
     * Não mantemos a transação aberta enquanto dependemos
     * de um serviço externo.
     */

    let emailSent = true;

    try {
      await sendVerificationEmail({
        to: owner.email,
        name: owner.name,
        token: verificationToken,
      });
    } catch (emailError) {
      emailSent = false;

      console.error(
        "[cadastro verification email]",
        emailError,
      );
    }

    /**
     * ------------------------------------------------------------------------
     * 29. RESPOSTA
     * ------------------------------------------------------------------------
     *
     * Nenhuma sessão é criada antes da confirmação do e-mail.
     */

    return securityHeaders(
      NextResponse.json(
        {
          success: true,
          tenant,
          emailSent,
          redirectUrl:
            `/verificar-email?email=${encodeURIComponent(
              owner.email,
            )}`,
        },
        {
          status: 201,
        },
      ),
    );
  } catch (err: unknown) {
    /**
     * Só fazemos ROLLBACK se realmente houver
     * uma transação aberta.
     */
    if (transactionStarted) {
      await client
        .query("ROLLBACK")
        .catch(() => {});
    }

    console.error(
      "[cadastro POST]",
      err,
    );

    /**
     * ------------------------------------------------------------------------
     * UNIQUE CONSTRAINT
     * ------------------------------------------------------------------------
     */

    if (
      err &&
      typeof err === "object" &&
      "code" in err &&
      "constraint" in err
    ) {
      const dbError =
        err as {
          code?: string;
          constraint?: string;
        };

      if (
        dbError.code === "23505" &&
        /billing_cpf_cnpj|idx_tenants_billing_cpf_cnpj/i.test(
          String(
            dbError.constraint || "",
          ),
        )
      ) {
        return jsonError(
          "Este CPF ou CNPJ já está vinculado a uma conta no FolhaAgenda. Entre para adicionar outro estabelecimento.",
          409,
          {
            code:
              "DOCUMENT_ALREADY_REGISTERED",
          },
        );
      }
    }

    /**
     * Não devolvemos detalhes internos do PostgreSQL
     * para o cliente.
     */

    return jsonError(
      "Não foi possível concluir o cadastro.",
      500,
      {
        code: "REGISTRATION_FAILED",
      },
    );
  } finally {
    client.release();
  }
}
