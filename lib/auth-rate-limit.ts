import { pool } from "@/lib/db";
import { IS_PRODUCTION_RUNTIME } from "@/lib/runtime-env";
import { createHash } from "crypto";

const WINDOW_MS = 15 * 60 * 1000;
const WINDOW_MINUTES = 15;

const IS_PRODUCTION = IS_PRODUCTION_RUNTIME;

/**
 * Limites padrão por ambiente.
 *
 * Produção:
 * - mais restritivo para proteger endpoints de autenticação.
 *
 * Desenvolvimento:
 * - mais permissivo para permitir testes locais sem ficar bloqueando
 *   o desenvolvedor a cada poucos testes.
 */
const DEFAULT_AUTH_LIMIT = IS_PRODUCTION ? 5 : 50;

type LimitResult =
  | { ok: true }
  | { ok: false; retryAfterSec: number };

function keyHash(key: string) {
  return createHash("sha256")
    .update(key, "utf8")
    .digest("hex");
}

function effectiveLimit(limit: number) {
  /**
   * O limite informado pelo endpoint continua sendo respeitado.
   *
   * Em desenvolvimento, porém, permitimos no mínimo 50 tentativas.
   * Isso evita que endpoints configurados com limites pequenos fiquem
   * atrapalhando os testes locais.
   *
   * Em produção, usamos exatamente o limite definido pelo endpoint.
   */
  if (IS_PRODUCTION) {
    return limit;
  }

  return Math.max(limit, DEFAULT_AUTH_LIMIT);
}

/**
 * Verifica se uma ou mais chaves já atingiram o limite.
 *
 * Não consome uma tentativa.
 *
 * Use quando quiser apenas consultar o estado do rate limit.
 */
export async function checkAuthRateLimit(
  keys: string[],
  limit: number = DEFAULT_AUTH_LIMIT,
): Promise<LimitResult> {
  if (!pool) {
    return {
      ok: false,
      retryAfterSec: 60,
    };
  }

  const resolvedLimit = effectiveLimit(limit);
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Remove registros antigos para evitar crescimento indefinido da tabela.
    await client.query(`
      DELETE FROM auth_rate_limits
      WHERE updated_at < NOW() - INTERVAL '24 hours'
    `);

    for (const key of keys) {
      const hash = keyHash(key);

      const { rows } = await client.query(
        `
          SELECT
            window_started_at,
            attempts
          FROM auth_rate_limits
          WHERE key_hash = $1
          FOR UPDATE
        `,
        [hash],
      );

      const row = rows[0];

      if (!row) {
        continue;
      }

      const elapsed =
        Date.now() -
        new Date(row.window_started_at).getTime();

      // A janela já expirou.
      if (elapsed >= WINDOW_MS) {
        continue;
      }

      if (Number(row.attempts) >= resolvedLimit) {
        const retryAfterSec = Math.max(
          1,
          Math.ceil((WINDOW_MS - elapsed) / 1000),
        );

        await client.query("ROLLBACK");

        return {
          ok: false,
          retryAfterSec,
        };
      }
    }

    await client.query("COMMIT");

    return {
      ok: true,
    };
  } catch {
    await client.query("ROLLBACK").catch(() => {});

    return {
      ok: false,
      retryAfterSec: 60,
    };
  } finally {
    client.release();
  }
}

/**
 * Consome uma tentativa de forma atômica.
 *
 * Use em endpoints cujo custo do processamento deve ser limitado
 * antes de executar trabalho caro.
 */
export async function consumeAuthRateLimit(
  keys: string[],
  limit: number = DEFAULT_AUTH_LIMIT,
): Promise<LimitResult> {
  if (!pool) {
    return {
      ok: false,
      retryAfterSec: 60,
    };
  }

  const resolvedLimit = effectiveLimit(limit);
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    for (const key of keys) {
      const hash = keyHash(key);

      const { rows } = await client.query(
        `
          SELECT
            window_started_at,
            attempts
          FROM auth_rate_limits
          WHERE key_hash = $1
          FOR UPDATE
        `,
        [hash],
      );

      const row = rows[0];

      /**
       * Primeira tentativa para esta chave.
       */
      if (!row) {
        await client.query(
          `
            INSERT INTO auth_rate_limits (
              key_hash,
              window_started_at,
              attempts,
              updated_at
            )
            VALUES ($1, NOW(), 1, NOW())
          `,
          [hash],
        );

        continue;
      }

      const elapsed =
        Date.now() -
        new Date(row.window_started_at).getTime();

      /**
       * A janela de 15 minutos expirou.
       *
       * Reinicia o contador.
       */
      if (elapsed >= WINDOW_MS) {
        await client.query(
          `
            UPDATE auth_rate_limits
            SET
              window_started_at = NOW(),
              attempts = 1,
              updated_at = NOW()
            WHERE key_hash = $1
          `,
          [hash],
        );

        continue;
      }

      /**
       * Limite atingido.
       */
      if (Number(row.attempts) >= resolvedLimit) {
        const retryAfterSec = Math.max(
          1,
          Math.ceil((WINDOW_MS - elapsed) / 1000),
        );

        await client.query("ROLLBACK");

        return {
          ok: false,
          retryAfterSec,
        };
      }

      /**
       * Consome uma tentativa.
       */
      await client.query(
        `
          UPDATE auth_rate_limits
          SET
            attempts = attempts + 1,
            updated_at = NOW()
          WHERE key_hash = $1
        `,
        [hash],
      );
    }

    await client.query("COMMIT");

    return {
      ok: true,
    };
  } catch {
    await client.query("ROLLBACK").catch(() => {});

    return {
      ok: false,
      retryAfterSec: 60,
    };
  } finally {
    client.release();
  }
}

/**
 * Registra uma falha de autenticação.
 *
 * Usado para aumentar o contador somente quando uma operação
 * de autenticação realmente falhou.
 */
export async function recordAuthFailure(
  keys: string[],
): Promise<void> {
  if (!pool) return;

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    await client.query(`
      DELETE FROM auth_rate_limits
      WHERE updated_at < NOW() - INTERVAL '24 hours'
    `);

    for (const key of keys) {
      const hash = keyHash(key);

      await client.query(
        `
          INSERT INTO auth_rate_limits (
            key_hash,
            window_started_at,
            attempts,
            updated_at
          )
          VALUES ($1, NOW(), 1, NOW())

          ON CONFLICT (key_hash)
          DO UPDATE SET
            window_started_at = CASE
              WHEN auth_rate_limits.window_started_at
                <= NOW() - INTERVAL '${WINDOW_MINUTES} minutes'
              THEN NOW()
              ELSE auth_rate_limits.window_started_at
            END,

            attempts = CASE
              WHEN auth_rate_limits.window_started_at
                <= NOW() - INTERVAL '${WINDOW_MINUTES} minutes'
              THEN 1
              ELSE auth_rate_limits.attempts + 1
            END,

            updated_at = NOW()
        `,
        [hash],
      );
    }

    await client.query("COMMIT");
  } catch {
    await client.query("ROLLBACK").catch(() => {});
  } finally {
    client.release();
  }
}

/**
 * Limpa falhas relacionadas a um e-mail.
 *
 * Quando o IP é informado, limpa a chave combinada
 * email + IP.
 */
export async function clearAuthFailures(
  email: string,
  ip?: string,
): Promise<void> {
  if (!pool) return;

  const keys = ip
    ? [`email-ip:${email}:${ip}`]
    : [`email:${email}`];

  await pool
    .query(
      `
        DELETE FROM auth_rate_limits
        WHERE key_hash = ANY($1::text[])
      `,
      [keys.map(keyHash)],
    )
    .catch(() => {});
}

/**
 * Registra uma tentativa de autenticação.
 */
export async function recordAuthAttempt(
  keys: string[],
): Promise<void> {
  if (!pool) return;

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    for (const key of keys) {
      const hash = keyHash(key);

      await client.query(
        `
          INSERT INTO auth_rate_limits (
            key_hash,
            window_started_at,
            attempts,
            updated_at
          )
          VALUES ($1, NOW(), 1, NOW())

          ON CONFLICT (key_hash)
          DO UPDATE SET
            window_started_at = CASE
              WHEN auth_rate_limits.window_started_at
                <= NOW() - INTERVAL '${WINDOW_MINUTES} minutes'
              THEN NOW()
              ELSE auth_rate_limits.window_started_at
            END,

            attempts = CASE
              WHEN auth_rate_limits.window_started_at
                <= NOW() - INTERVAL '${WINDOW_MINUTES} minutes'
              THEN 1
              ELSE auth_rate_limits.attempts + 1
            END,

            updated_at = NOW()
        `,
        [hash],
      );
    }

    await client.query("COMMIT");
  } catch {
    await client.query("ROLLBACK").catch(() => {});
  } finally {
    client.release();
  }
}
