import { pool } from "@/lib/db";
import { hashToken } from "@/lib/security";

export type EmailVerificationResult =
  | {
      ok: true;
      email: string;
      tenantSlug: string;
      message: string;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Confirma um token de e-mail de forma atômica.
 *
 * Esta função roda no servidor e é usada pela página /verificar-email.
 * Assim, o navegador não precisa fazer um fetch para confirmar o token e
 * não fica preso em um estado de "Validando..." caso a chamada da API
 * seja interceptada, bloqueada ou demore.
 */
export async function verifyEmailToken(token: string): Promise<EmailVerificationResult> {
  if (!pool) {
    return { ok: false, error: "Não foi possível confirmar seu e-mail agora. Tente novamente em instantes." };
  }

  if (!token || token.length < 32 || token.length > 256) {
    return { ok: false, error: "Este link é inválido ou expirou." };
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const { rows } = await client.query(
      `SELECT
          evt.id,
          evt.member_id,
          tm.email,
          t.slug AS tenant_slug
       FROM email_verification_tokens evt
       JOIN account_users tm ON tm.id = evt.member_id
       JOIN tenant_members m ON m.user_id = tm.id
       JOIN tenants t ON t.id = m.tenant_id
       WHERE evt.token_hash = $1
         AND evt.used_at IS NULL
         AND evt.expires_at > NOW()
         AND tm.is_active = true
       LIMIT 1
       FOR UPDATE OF evt`,
      [hashToken(token)]
    );

    const tokenRow = rows[0];

    if (!tokenRow) {
      await client.query("ROLLBACK");
      return { ok: false, error: "Este link é inválido ou expirou." };
    }

    await client.query(
      `UPDATE account_users
          SET email_verified = true,
              email_verified_at = COALESCE(email_verified_at, NOW())
        WHERE id = $1
          AND is_active = true`,
      [tokenRow.member_id]
    );

    // O token atual e qualquer token anterior do mesmo usuário deixam de ser
    // reutilizáveis depois da confirmação.
    await client.query(
      `UPDATE email_verification_tokens
          SET used_at = NOW()
        WHERE member_id = $1
          AND used_at IS NULL`,
      [tokenRow.member_id]
    );

    await client.query("COMMIT");

    return {
      ok: true,
      email: tokenRow.email,
      tenantSlug: tokenRow.tenant_slug,
      message: "E-mail confirmado com sucesso.",
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("[verify-email]", error);
    return {
      ok: false,
      error: "Não foi possível confirmar o e-mail agora. Tente abrir o link novamente.",
    };
  } finally {
    client.release();
  }
}
