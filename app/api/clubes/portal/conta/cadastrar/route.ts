import bcrypt from "bcryptjs";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { pool } from "@/lib/db";
import { clientIpFrom, securityHeaders } from "@/lib/security";
import { consumeAuthRateLimit } from "@/lib/auth-rate-limit";
import { CLUB_CUSTOMER_COOKIE, clubCustomerCookieOptions, clubCpfHash, createClubCustomerSession, normalizeClubCpf, normalizeClubWhatsapp, protectClubCpf } from "@/lib/club-customer-account";
import { CLUB_PORTAL_COOKIE, clubPortalCookieOptions } from "@/lib/club-portal";

const schema = z.object({
  name: z.string().trim().min(2).max(255),
  cpf: z.string().min(11).max(18),
  whatsapp: z.string().min(10).max(25),
  password: z.string().min(10).max(72),
  legalAccepted: z.literal(true, { error: "Aceite os Termos de Uso e a Política de Privacidade para criar sua conta." }),
  termsVersion: z.literal("2026.10.1"),
  privacyVersion: z.literal("2026.10.1"),
}).strict();
const reply = (body: unknown, status = 200) => securityHeaders(NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } }));

export async function POST(req: NextRequest) {
  if (!pool) return reply({ error: "Serviço indisponível." }, 503);
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return reply({ error: "Confira nome, CPF, WhatsApp e senha de pelo menos 10 caracteres." }, 400);
  if (Buffer.byteLength(parsed.data.password, "utf8") > 72) return reply({ error: "A senha é muito longa." }, 400);
  const cpf = normalizeClubCpf(parsed.data.cpf);
  const whatsapp = normalizeClubWhatsapp(parsed.data.whatsapp);
  if (!cpf || !whatsapp) return reply({ error: "Informe um CPF válido e um WhatsApp com DDD." }, 400);
  const cpfHash = clubCpfHash(cpf);
  const limit = await consumeAuthRateLimit([`club-account-register-ip:${clientIpFrom(req)}`, `club-account-register-cpf:${cpfHash}`], 5);
  if (!limit.ok) return reply({ error: "Aguarde antes de tentar novamente." }, 429);
  const client = await pool.connect();
  try {
    const passwordHash = await bcrypt.hash(parsed.data.password, 12);
    await client.query("BEGIN");
    const created = await client.query(`INSERT INTO club_customer_accounts(name,cpf_lookup_hash,cpf_ciphertext,whatsapp,password_hash)
      VALUES($1,$2,$3,$4,$5) RETURNING id`, [parsed.data.name,cpfHash,protectClubCpf(cpf),whatsapp,passwordHash]);
    const accountId = created.rows[0].id as string;
    await client.query(`INSERT INTO club_customer_legal_acceptances(account_id,terms_version,privacy_version,user_agent)
      VALUES($1,$2,$3,$4)`, [accountId, parsed.data.termsVersion, parsed.data.privacyVersion,
      req.headers.get("user-agent")?.slice(0, 1000) ?? null]);
    await client.query("COMMIT");
    const token = await createClubCustomerSession(pool, accountId);
    const response = reply({ authenticated: true, name: parsed.data.name }, 201);
    response.cookies.set(CLUB_CUSTOMER_COOKIE, token, clubCustomerCookieOptions);
    response.cookies.set(CLUB_PORTAL_COOKIE, "", { ...clubPortalCookieOptions, maxAge: 0 });
    return response;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if ((error as {code?:string})?.code === "23505") return reply({ error: "CPF ou WhatsApp já cadastrado. Entre na sua conta." }, 409);
    console.error("[club-customer-register]", error instanceof Error ? error.name : "unknown");
    return reply({ error: "Não foi possível criar sua conta agora." }, 500);
  } finally {
    client.release();
  }
}
