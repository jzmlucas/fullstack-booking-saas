import { randomInt } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { pool } from "@/lib/db";
import { consumeAuthRateLimit } from "@/lib/auth-rate-limit";
import { clientIpFrom, securityHeaders } from "@/lib/security";
import { decryptSecret } from "@/lib/secret-box";
import { clubCpfHash, normalizeClubCpf } from "@/lib/club-customer-account";
import { hashClubPortalToken } from "@/lib/club-portal";
import { enviarMensagem, statusInstancia } from "@/lib/whatsapp";

const schema = z.object({ cpf: z.string().min(11).max(18) }).strict();
const genericMessage = "Se os dados corresponderem a uma conta e houver WhatsApp conectado, enviaremos uma senha temporária. Ela vale por 15 minutos.";
const reply = (body: unknown, status = 200) => securityHeaders(NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } }));
const passwordAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%";

function createTemporaryPassword() {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#$%";
  const chars = [upper, lower, digits, symbols].map((set) => set[randomInt(set.length)]);
  for (let i = 0; i < 12; i++) chars.push(passwordAlphabet[randomInt(passwordAlphabet.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

export async function POST(request: NextRequest) {
  if (!pool) return reply({ error: "Serviço indisponível." }, 503);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply({ error: "Informe o CPF cadastrado." }, 400);
  const cpf = normalizeClubCpf(parsed.data.cpf);
  if (!cpf) return reply({ error: "Confira o CPF informado." }, 400);

  const cpfHash = clubCpfHash(cpf);
  const limit = await consumeAuthRateLimit([
    `club-password-reset-ip:${clientIpFrom(request)}`,
    `club-password-reset-cpf:${hashClubPortalToken(cpfHash)}`,
  ], 3);
  if (!limit.ok) return reply({ error: "Muitas solicitações. Aguarde 15 minutos antes de tentar novamente." }, 429);

  let accountId: string | null = null;
  let temporaryHash: string | null = null;
  try {
    const accountResult = await pool.query(
      `SELECT id,name,whatsapp FROM club_customer_accounts
        WHERE cpf_lookup_hash=$1 LIMIT 1`,
      [cpfHash],
    );
    const account = accountResult.rows[0];
    if (!account) return reply({ success: true, message: genericMessage });
    accountId = account.id;

    const { rows: candidates } = await pool.query(
      `SELECT t.id,t.name,t.whatsapp_instance_name,t.whatsapp_instance_token_ciphertext
         FROM club_customer_tenant_links l
         JOIN tenants t ON t.id=l.tenant_id
        WHERE l.account_id=$1 AND t.whatsapp_status='CONECTADO'
          AND t.whatsapp_instance_name IS NOT NULL
          AND t.whatsapp_instance_token_ciphertext IS NOT NULL
        ORDER BY t.whatsapp_connected_at DESC NULLS LAST,t.created_at
        LIMIT 10`,
      [account.id],
    );
    if (!candidates.length) return reply({ success: true, message: genericMessage });

    const temporaryPassword = createTemporaryPassword();
    temporaryHash = await bcrypt.hash(temporaryPassword, 12);
    await pool.query(
      `UPDATE club_customer_accounts
          SET temporary_password_hash=$2,
              temporary_password_expires_at=NOW()+INTERVAL '15 minutes',
              updated_at=NOW()
        WHERE id=$1`,
      [account.id, temporaryHash],
    );

    const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "");
    const text = `FolhaAgenda Clubes: sua senha temporária é ${temporaryPassword}. Ela expira em 15 minutos. Entre em ${appUrl}/clubes/portal e escolha uma nova senha para continuar. Se você não pediu esta senha, ignore esta mensagem.`;
    let delivered = false;
    for (const candidate of candidates) {
      try {
        const token = decryptSecret(candidate.whatsapp_instance_token_ciphertext);
        const state = await statusInstancia(candidate.whatsapp_instance_name, token);
        const connectionState = state?.instance?.state || state?.state;
        if (connectionState !== "open") continue;
        await enviarMensagem(candidate.whatsapp_instance_name, token, account.whatsapp, text);
        delivered = true;
        break;
      } catch (error) {
        console.error("[club-password-reset] WhatsApp delivery failed", {
          tenantId: candidate.id,
          error: error instanceof Error ? error.name : "unknown",
        });
      }
    }

    if (delivered) {
      await pool.query(`UPDATE club_customer_sessions SET revoked_at=NOW()
        WHERE account_id=$1 AND revoked_at IS NULL`, [account.id]).catch(() => {});
      await pool.query(`UPDATE club_portal_sessions cps SET revoked_at=NOW()
        FROM club_customer_tenant_links l
        WHERE l.account_id=$1 AND cps.tenant_id=l.tenant_id AND cps.customer_id=l.customer_id
          AND cps.revoked_at IS NULL`, [account.id]).catch(() => {});
    }

    if (!delivered) {
      await pool.query(
        `UPDATE club_customer_accounts
            SET temporary_password_hash=NULL,temporary_password_expires_at=NULL,updated_at=NOW()
          WHERE id=$1 AND temporary_password_hash=$2`,
        [account.id, temporaryHash],
      );
      temporaryHash = null;
    }
    return reply({ success: true, message: genericMessage });
  } catch (error) {
    if (accountId && temporaryHash) {
      await pool.query(
        `UPDATE club_customer_accounts
            SET temporary_password_hash=NULL,temporary_password_expires_at=NULL,updated_at=NOW()
          WHERE id=$1 AND temporary_password_hash=$2`,
        [accountId, temporaryHash],
      ).catch(() => {});
    }
    console.error("[club-password-reset] Request failed", error instanceof Error ? error.name : "unknown");
    return reply({ success: true, message: genericMessage });
  }
}
