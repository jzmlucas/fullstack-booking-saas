import { createHmac } from "node:crypto";

import { pool } from "@/lib/db";
import {
  IS_DEVELOPMENT_RUNTIME,
  IS_PRODUCTION_RUNTIME,
} from "@/lib/runtime-env";

/**
 * ============================================================================
 * AMBIENTE
 * ============================================================================
 */

const IS_PRODUCTION = IS_PRODUCTION_RUNTIME;

const IS_DEVELOPMENT = IS_DEVELOPMENT_RUNTIME;

/**
 * ============================================================================
 * PROTEÇÃO CONTRA ABUSO DE HOLD
 * ============================================================================
 *
 * Produção:
 *   12 tentativas / 10 minutos
 *   CAPTCHA a partir da 8ª tentativa
 *
 * Desenvolvimento:
 *   50 tentativas / 10 minutos
 *   CAPTCHA a partir da 40ª tentativa
 *
 * O objetivo é não atrapalhar testes locais, mas manter uma proteção
 * real no ambiente público.
 */

const WINDOW_MS = 10 * 60 * 1000;

/** Secret de teste da Cloudflare que sempre valida (somente desenvolvimento). */
const CLOUDFLARE_TEST_SECRET_ALWAYS_PASS =
  "1x0000000000000000000000000000000AA";

const MAX_ATTEMPTS = IS_PRODUCTION
  ? 12
  : 50;

const CAPTCHA_AFTER_ATTEMPTS =
  IS_PRODUCTION
    ? 8
    : 40;

// Um IP pode representar muitos clientes (NAT/proxy). Após este volume,
// exigimos Turnstile, mas não bloqueamos todo o IP de forma rígida.
const IP_CAPTCHA_AFTER_ATTEMPTS = 80;

/**
 * ============================================================================
 * TIPOS
 * ============================================================================
 */

export type HoldProtectionResult =
  | {
      allowed: true;
    }
  | {
      allowed: false;
      reason: "RATE_LIMITED";
      retryAfterSec: number;
    }
  | {
      allowed: false;
      reason: "CAPTCHA_REQUIRED";
    };

export type TurnstileVerificationResult =
  | {
      enabled: false;
      valid: true;
    }
  | {
      enabled: true;
      valid: false;
      reason:
        | "MISSING_TOKEN"
        | "CONFIGURATION"
        | "NETWORK_ERROR"
        | "INVALID_RESPONSE"
        | "HOSTNAME_MISMATCH"
        | "ACTION_MISMATCH";
    }
  | {
      enabled: true;
      valid: true;
    };

/**
 * ============================================================================
 * SEGREDO PARA SUBJECTS DE ABUSE
 * ============================================================================
 */

function signingSecret(): string {
  const secret =
    process.env.SESSION_SECRET;

  if (
    !secret ||
    Buffer.byteLength(secret, "utf8") < 32
  ) {
    throw new Error(
      "SESSION_SECRET não configurado corretamente.",
    );
  }

  return secret;
}

/**
 * ============================================================================
 * SUBJECT DE ABUSO
 * ============================================================================
 *
 * Nunca armazenamos IP/e-mail/etc. diretamente.
 *
 * O valor é transformado em HMAC usando SESSION_SECRET.
 */

export function abuseSubject(
  kind: "actor" | "ip",
  value: string,
): string {
  const normalizedValue =
    value.trim();

  const digest = createHmac(
    "sha256",
    signingSecret(),
  )
    .update(normalizedValue)
    .digest("base64url");

  return `${kind}:${digest}`;
}

/**
 * ============================================================================
 * HOLD RATE LIMIT
 * ============================================================================
 */

export async function checkHoldProtection(
  tenantId: string,
  subjects: string[],
  captchaVerified: boolean,
): Promise<HoldProtectionResult> {
  if (!pool) {
    /**
     * Fail closed.
     *
     * Se o mecanismo de proteção não consegue consultar o banco,
     * não permitimos uma operação pública potencialmente abusável.
     */
    return {
      allowed: false,
      reason: "RATE_LIMITED",
      retryAfterSec: 60,
    };
  }

  /**
   * Remove duplicidades.
   *
   * Isso evita contar duas vezes o mesmo subject caso um chamador
   * monte a lista incorretamente.
   */
  const uniqueSubjects = [
    ...new Set(
      subjects
        .map((subject) => subject.trim())
        .filter(Boolean),
    ),
  ];

  if (uniqueSubjects.length === 0) {
    /**
     * Não existe identidade de abuso para proteger.
     *
     * Falhamos fechado.
     */
    return {
      allowed: false,
      reason: "RATE_LIMITED",
      retryAfterSec: 60,
    };
  }

  const client =
    await pool.connect();

  try {
    await client.query("BEGIN");

    const now = Date.now();

    let requiresCaptcha = false;

    /**
     * ------------------------------------------------------------------------
     * 1. Verifica todos os subjects
     * ------------------------------------------------------------------------
     */

    for (const subject of uniqueSubjects) {
      const isIpSubject = subject.startsWith("ip:");
      /**
       * Lock transacional por tenant + subject.
       *
       * Evita corrida entre dois requests simultâneos.
       */
      await client.query(
        `
          SELECT pg_advisory_xact_lock(
            hashtextextended($1, 0)
          )
        `,
        [
          `hold-rate:${tenantId}:${subject}`,
        ],
      );

      const {
        rows,
      } = await client.query(
        `
          SELECT
            window_started_at,
            attempts
          FROM booking_rate_limits
          WHERE tenant_id = $1
            AND subject = $2
          FOR UPDATE
        `,
        [
          tenantId,
          subject,
        ],
      );

      const row = rows[0];

      const windowExpired =
        !row ||
        now -
            new Date(
              row.window_started_at,
            ).getTime() >=
          WINDOW_MS;

      const attempts =
        windowExpired
          ? 0
          : Number(row.attempts);

      /**
       * Proteção contra dados corrompidos/inesperados.
       */
      if (
        !Number.isFinite(attempts) ||
        attempts < 0
      ) {
        await client.query(
          `
            DELETE FROM booking_rate_limits
            WHERE tenant_id = $1
              AND subject = $2
          `,
          [
            tenantId,
            subject,
          ],
        );

        continue;
      }

      /**
       * Limite máximo atingido.
       */
      if (
        !isIpSubject && attempts >= MAX_ATTEMPTS
      ) {
        const elapsed =
          now -
          new Date(
            row.window_started_at,
          ).getTime();

        const retryAfterSec =
          Math.max(
            1,
            Math.ceil(
              (WINDOW_MS - elapsed) /
                1000,
            ),
          );

        await client.query(
          "ROLLBACK",
        );

        return {
          allowed: false,
          reason: "RATE_LIMITED",
          retryAfterSec,
        };
      }

      /**
       * Atingiu o nível em que CAPTCHA passa a ser obrigatório.
       */
      if (
        attempts >=
        (isIpSubject ? IP_CAPTCHA_AFTER_ATTEMPTS : CAPTCHA_AFTER_ATTEMPTS)
      ) {
        requiresCaptcha = true;
      }
    }

    /**
     * ------------------------------------------------------------------------
     * 2. CAPTCHA obrigatório
     * ------------------------------------------------------------------------
     */

    if (
      requiresCaptcha &&
      !captchaVerified
    ) {
      await client.query(
        "ROLLBACK",
      );

      return {
        allowed: false,
        reason: "CAPTCHA_REQUIRED",
      };
    }

    /**
     * ------------------------------------------------------------------------
     * 3. Consome tentativa
     * ------------------------------------------------------------------------
     */

    for (const subject of uniqueSubjects) {
      await client.query(
        `
          INSERT INTO booking_rate_limits (
            tenant_id,
            subject,
            window_started_at,
            attempts,
            updated_at
          )
          VALUES (
            $1,
            $2,
            NOW(),
            1,
            NOW()
          )
          ON CONFLICT (
            tenant_id,
            subject
          )
          DO UPDATE SET
            window_started_at =
              CASE
                WHEN booking_rate_limits.window_started_at
                  <= NOW() - INTERVAL '10 minutes'
                THEN NOW()
                ELSE booking_rate_limits.window_started_at
              END,

            attempts =
              CASE
                WHEN booking_rate_limits.window_started_at
                  <= NOW() - INTERVAL '10 minutes'
                THEN 1
                ELSE booking_rate_limits.attempts + 1
              END,

            updated_at = NOW()
        `,
        [
          tenantId,
          subject,
        ],
      );
    }

    await client.query(
      "COMMIT",
    );

    return {
      allowed: true,
    };
  } catch (error) {
    await client
      .query("ROLLBACK")
      .catch(() => {});

    console.error(
      "[hold-protection]",
      error,
    );

    /**
     * Fail closed.
     */
    return {
      allowed: false,
      reason: "RATE_LIMITED",
      retryAfterSec: 60,
    };
  } finally {
    client.release();
  }
}

/**
 * ============================================================================
 * HOSTNAMES PERMITIDOS PELO TURNSTILE
 * ============================================================================
 *
 * Produção pode ter:
 *
 *   folhaagenda.com.br
 *   www.folhaagenda.com.br
 *
 * Configure opcionalmente:
 *
 * TURNSTILE_ALLOWED_HOSTNAMES="folhaagenda.com.br,www.folhaagenda.com.br"
 *
 * Se não existir, usamos o hostname de NEXT_PUBLIC_APP_URL (e seu par www/raiz).
 */

function allowedTurnstileHostnames(): string[] {
  const configured =
    process.env
      .TURNSTILE_ALLOWED_HOSTNAMES
      ?.split(",")
      .map((value) =>
        value.trim().toLowerCase(),
      )
      .filter(Boolean);

  if (
    configured &&
    configured.length > 0
  ) {
    return configured;
  }

  const appUrl =
    process.env
      .NEXT_PUBLIC_APP_URL
      ?.trim();

  if (!appUrl) {
    return [];
  }

  try {
    const hostname =
      new URL(appUrl)
        .hostname
        .toLowerCase();

    /**
     * Mesma regra do CSRF (lib/security.ts): o domínio raiz e o "www"
     * são tratados como equivalentes. Sem isso, um site configurado como
     * https://exemplo.com.br e acessado por www.exemplo.com.br teria todo
     * token do Turnstile recusado por HOSTNAME_MISMATCH.
     *
     * Para controle exato, defina TURNSTILE_ALLOWED_HOSTNAMES.
     */
    const bare = hostname.startsWith("www.")
      ? hostname.slice(4)
      : hostname;

    return [...new Set([bare, `www.${bare}`])];
  } catch {
    return [];
  }
}

/**
 * ============================================================================
 * TURNSTILE
 * ============================================================================
 *
 * action:
 *
 *   booking_hold  -> agendamento/hold
 *   register      -> cadastro
 *
 * O default continua sendo "booking_hold" para não quebrar chamadas
 * existentes que ainda utilizam apenas:
 *
 *   verifyTurnstile(token, ip)
 */

export async function verifyTurnstile(
  token: string | undefined,
  remoteIp: string,
  expectedAction = "booking_hold",
): Promise<TurnstileVerificationResult> {
  const secret =
    process.env.TURNSTILE_SECRET_KEY
      ?.trim();

  /**
   * Sem secret:
   *
   * O endpoint de produção deve detectar configuração incompleta.
   *
   * Em desenvolvimento, o Turnstile pode ser opcional.
   */
  if (!secret) {
    return {
      enabled: false,
      valid: true,
    };
  }

  /**
   * Token obrigatório quando Turnstile está habilitado.
   */
  const normalizedToken =
    token?.trim() || "";

  if (!normalizedToken) {
    return {
      enabled: true,
      valid: false,
      reason: "MISSING_TOKEN",
    };
  }

  /**
   * --------------------------------------------------------------------------
   * Validação de configuração
   * --------------------------------------------------------------------------
   */

  if (
    IS_PRODUCTION &&
    Buffer.byteLength(
      secret,
      "utf8",
    ) < 20
  ) {
    console.error(
      "[turnstile] TURNSTILE_SECRET_KEY parece inválido.",
    );

    return {
      enabled: true,
      valid: false,
      reason: "CONFIGURATION",
    };
  }

  /**
   * --------------------------------------------------------------------------
   * Request Cloudflare
   * --------------------------------------------------------------------------
   */

  try {
    const body =
      new URLSearchParams();

    body.set(
      "secret",
      secret,
    );

    body.set(
      "response",
      normalizedToken,
    );

    /**
     * Nunca enviamos placeholders como remote IP.
     */
    const normalizedIp =
      remoteIp.trim();

    if (
      normalizedIp &&
      normalizedIp !==
        "untrusted-proxy" &&
      normalizedIp !==
        "unknown"
    ) {
      body.set(
        "remoteip",
        normalizedIp,
      );
    }

    const response =
      await fetch(
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        {
          method: "POST",
          headers: {
            "Content-Type":
              "application/x-www-form-urlencoded",
          },
          body,
          signal:
            AbortSignal.timeout(
              5000,
            ),
          cache: "no-store",
        },
      );

    /**
     * Cloudflare pode responder erro HTTP.
     *
     * Não assumimos que sempre existe JSON válido.
     */
    const raw =
      await response.text();

    if (!response.ok) {
      console.error(
        "[turnstile] Cloudflare HTTP error:",
        response.status,
      );

      return {
        enabled: true,
        valid: false,
        reason: "NETWORK_ERROR",
      };
    }

    let payload: {
      success?: boolean;
      action?: string;
      hostname?: string;
      "error-codes"?: string[];
    };

    try {
      payload =
        JSON.parse(raw);
    } catch {
      console.error(
        "[turnstile] Resposta inválida da Cloudflare.",
      );

      return {
        enabled: true,
        valid: false,
        reason: "INVALID_RESPONSE",
      };
    }

    /**
     * Cloudflare rejeitou o token.
     */
    if (
      payload.success !== true
    ) {
      return {
        enabled: true,
        valid: false,
        reason: "INVALID_RESPONSE",
      };
    }

    /**
     * Chaves de TESTE da Cloudflare (1x000...AA) sempre respondem com
     * action "test" e hostname "localhost"/"example.com", então a validação
     * de action/hostname nunca passaria em desenvolvimento. Nunca se aplica
     * em produção (e validate-production-env.mjs já recusa essas chaves).
     */
    if (!IS_PRODUCTION && secret === CLOUDFLARE_TEST_SECRET_ALWAYS_PASS) {
      return {
        enabled: true,
        valid: true,
      };
    }

    /**
     * ------------------------------------------------------------------------
     * ACTION
     * ------------------------------------------------------------------------
     *
     * Isso impede que um token emitido para uma finalidade seja reutilizado
     * em outra.
     */

    if (
      payload.action !==
      expectedAction
    ) {
      console.warn(
        "[turnstile] Action mismatch.",
        {
          expected: expectedAction,
          received:
            payload.action,
        },
      );

      return {
        enabled: true,
        valid: false,
        reason: "ACTION_MISMATCH",
      };
    }

    /**
     * ------------------------------------------------------------------------
     * HOSTNAME
     * ------------------------------------------------------------------------
     */

    const allowedHosts =
      allowedTurnstileHostnames();

    /**
     * Em produção, hostname precisa ser explicitamente validado.
     */
    if (
      IS_PRODUCTION
    ) {
      if (
        allowedHosts.length === 0
      ) {
        console.error(
          "[turnstile] Nenhum hostname permitido configurado em produção.",
        );

        return {
          enabled: true,
          valid: false,
          reason: "CONFIGURATION",
        };
      }

      const receivedHostname =
        payload.hostname
          ?.trim()
          .toLowerCase();

      if (
        !receivedHostname ||
        !allowedHosts.includes(
          receivedHostname,
        )
      ) {
        console.warn(
          "[turnstile] Hostname mismatch.",
          {
            received:
              receivedHostname,
            allowed:
              allowedHosts,
          },
        );

        return {
          enabled: true,
          valid: false,
          reason:
            "HOSTNAME_MISMATCH",
        };
      }
    } else if (
      allowedHosts.length > 0
    ) {
      /**
       * Em desenvolvimento, se configuramos um hostname, também
       * validamos. Isso ajuda a detectar configuração errada sem
       * bloquear instalações locais que não possuem hostname configurado.
       */
      const receivedHostname =
        payload.hostname
          ?.trim()
          .toLowerCase();

      if (
        receivedHostname &&
        !allowedHosts.includes(
          receivedHostname,
        )
      ) {
        console.warn(
          "[turnstile] Hostname mismatch em desenvolvimento.",
          {
            received:
              receivedHostname,
            allowed:
              allowedHosts,
          },
        );

        return {
          enabled: true,
          valid: false,
          reason:
            "HOSTNAME_MISMATCH",
        };
      }
    }

    /**
     * Tudo certo.
     */
    return {
      enabled: true,
      valid: true,
    };
  } catch (error) {
    console.error(
      "[turnstile] Erro ao verificar token:",
      error,
    );

    return {
      enabled: true,
      valid: false,
      reason: "NETWORK_ERROR",
    };
  }
}

/**
 * ============================================================================
 * SITE KEY
 * ============================================================================
 *
 * Site key nunca é segredo e pode ser enviada ao frontend.
 */

export function turnstileSiteKey(): string | null {
  return (
    process.env
      .NEXT_PUBLIC_TURNSTILE_SITE_KEY
      ?.trim() || null
  );
}
