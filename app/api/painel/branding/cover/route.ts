import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { pool } from "@/lib/db";
import { enforceRateLimit, rateLimitDimensions, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";
import { securityHeaders } from "@/lib/security";

const MAX_BYTES = 500_000;
function isWebp(bytes: Uint8Array) {
  return bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
}

export async function GET(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  if (!pool) return securityHeaders(NextResponse.json({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, { status: 503 }));
  const { rows } = await pool.query(`SELECT public_cover_webp FROM tenants WHERE id=$1`, [auth.user.tenantId]);
  if (!rows[0]?.public_cover_webp) return new NextResponse("Not found", { status: 404 });
  return securityHeaders(new NextResponse(new Uint8Array(rows[0].public_cover_webp), { headers: { "Content-Type": "image/webp", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } }));
}

export async function POST(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelWrite, rateLimitDimensions(request, { type: "user", value: auth.user.id }, { type: "tenant", value: auth.user.tenantId }));
  if (!rate.allowed) return rateLimitResponse(rate);
  if (!pool) return securityHeaders(NextResponse.json({ error: "Não foi possível salvar a capa agora. Tente novamente em instantes." }, { status: 503 }));
  const file = (await request.formData()).get("file");
  if (!(file instanceof File) || file.size <= 0 || file.size > MAX_BYTES) return securityHeaders(NextResponse.json({ error: "Envie uma imagem WebP de até 500 KB." }, { status: 400 }));
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isWebp(bytes)) return securityHeaders(NextResponse.json({ error: "A imagem precisa estar em WebP válido." }, { status: 415 }));
  await pool.query(`UPDATE tenants SET public_cover_webp=$2, public_cover_size_bytes=$3, public_cover_updated_at=NOW(), updated_at=NOW() WHERE id=$1`, [auth.user.tenantId, Buffer.from(bytes), bytes.byteLength]);
  return securityHeaders(NextResponse.json({ success: true, coverUrl: `/api/public/${encodeURIComponent(auth.user.tenantSlug)}/branding/cover?v=${Date.now()}` }));
}

export async function DELETE(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelWrite, rateLimitDimensions(request, { type: "user", value: auth.user.id }, { type: "tenant", value: auth.user.tenantId }));
  if (!rate.allowed) return rateLimitResponse(rate);
  if (!pool) return securityHeaders(NextResponse.json({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, { status: 503 }));
  await pool.query(`UPDATE tenants SET public_cover_webp=NULL, public_cover_size_bytes=NULL, public_cover_updated_at=NULL, updated_at=NOW() WHERE id=$1`, [auth.user.tenantId]);
  return securityHeaders(NextResponse.json({ success: true }));
}
