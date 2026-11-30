import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { pool } from "@/lib/db";
import { findTenantBySlug } from "@/lib/server-data";
import { encryptSecret } from "@/lib/secret-box";
import { noStoreResponse, sameOriginRequest, securityHeaders } from "@/lib/security";
import { enforceRateLimit, publicRateLimitDimensions, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";

const bodySchema = z.object({
  token: z.string().regex(/^(?:[a-f0-9]{64}|tok_[A-Za-z0-9_-]{8,128})$/i),
  subscription: z.object({ endpoint: z.string().url().max(2048), expirationTime: z.number().nullable().optional(),
    keys: z.object({ p256dh: z.string().regex(/^[A-Za-z0-9_-]{40,256}$/), auth: z.string().regex(/^[A-Za-z0-9_-]{8,128}$/) }).strict() }).strict(),
}).strict();

function safePushEndpoint(endpoint: string) {
  const url = new URL(endpoint);
  return url.protocol === "https:" && !url.username && !url.password && !url.port &&
    ["fcm.googleapis.com", "updates.push.services.mozilla.com", "push.services.mozilla.com", "web.push.apple.com"].includes(url.hostname);
}

export async function GET() {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  return noStoreResponse(NextResponse.json({ available: Boolean(publicKey && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT), publicKey: publicKey || null }));
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return securityHeaders(NextResponse.json({ error: "Estabelecimento inválido." }, { status: 400 }));
  const tenant = await findTenantBySlug(slug);
  if (!tenant) return securityHeaders(NextResponse.json({ error: "Estabelecimento não encontrado." }, { status: 404 }));
  if (!sameOriginRequest(request).allowed) return securityHeaders(NextResponse.json({ error: "Origem não autorizada." }, { status: 403 }));
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY || !process.env.VAPID_SUBJECT || !pool) return securityHeaders(NextResponse.json({ error: "Notificações neste dispositivo indisponíveis." }, { status: 503 }));
  const rate = await enforceRateLimit(request, RATE_LIMITS.publicManage, publicRateLimitDimensions(request, tenant.id));
  if (!rate.allowed) return securityHeaders(rateLimitResponse(rate));
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !safePushEndpoint(parsed.data.subscription.endpoint)) return securityHeaders(NextResponse.json({ error: "Assinatura de notificação inválida." }, { status: 400 }));
  const encrypted = encryptSecret(JSON.stringify(parsed.data.subscription));
  const result = await pool.query(`INSERT INTO appointment_push_subscriptions (tenant_id,appointment_id,subscription_ciphertext)
    SELECT a.tenant_id,a.id,$3 FROM appointments a
    WHERE a.tenant_id=$1 AND a.cancel_token=$2 AND a.cancel_token_expires_at>NOW()
      AND a.status='confirmed' AND a.start_at>NOW() AND a.reminder_enabled=true
    ON CONFLICT (tenant_id,appointment_id) DO UPDATE SET subscription_ciphertext=EXCLUDED.subscription_ciphertext
    RETURNING appointment_id`, [tenant.id, parsed.data.token, encrypted]);
  if (!result.rowCount) return securityHeaders(NextResponse.json({ error: "Agendamento ativo não encontrado." }, { status: 404 }));
  return noStoreResponse(NextResponse.json({ success: true }));
}
