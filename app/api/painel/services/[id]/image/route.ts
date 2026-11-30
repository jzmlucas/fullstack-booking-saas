import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { pool } from "@/lib/db";
import { enforceRateLimit, rateLimitDimensions, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";
import { securityHeaders } from "@/lib/security";

const MAX_BYTES = 200_000;
function isWebp(bytes: Uint8Array) { return bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"; }

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth(request, ["owner", "reception"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelWrite, rateLimitDimensions(request, { type: "user", value: auth.user.id }, { type: "tenant", value: auth.user.tenantId }));
  if (!rate.allowed) return rateLimitResponse(rate);
  if (!pool) return securityHeaders(NextResponse.json({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, { status: 503 }));
  const id = (await params).id;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return securityHeaders(NextResponse.json({ error: "Serviço inválido." }, { status: 400 }));
  const file = (await request.formData()).get("file");
  if (!(file instanceof File) || file.size <= 0 || file.size > MAX_BYTES) return securityHeaders(NextResponse.json({ error: "Envie uma imagem WebP de até 200 KB." }, { status: 400 }));
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isWebp(bytes)) return securityHeaders(NextResponse.json({ error: "A imagem precisa estar em WebP válido." }, { status: 415 }));
  const { rowCount } = await pool.query(`UPDATE services SET image_webp=$3,image_size_bytes=$4,image_updated_at=NOW(),updated_at=NOW() WHERE tenant_id=$1 AND id=$2`, [auth.user.tenantId, id, Buffer.from(bytes), bytes.byteLength]);
  if (!rowCount) return securityHeaders(NextResponse.json({ error: "Serviço não encontrado." }, { status: 404 }));
  return securityHeaders(NextResponse.json({ success: true, imageUrl: `/api/public/${encodeURIComponent(auth.user.tenantSlug)}/services/${id}/image?v=${Date.now()}` }));
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth(request, ["owner", "reception"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelWrite, rateLimitDimensions(request, { type: "user", value: auth.user.id }, { type: "tenant", value: auth.user.tenantId }));
  if (!rate.allowed) return rateLimitResponse(rate);
  if (!pool) return securityHeaders(NextResponse.json({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, { status: 503 }));
  const id = (await params).id;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return securityHeaders(NextResponse.json({ error: "Serviço inválido." }, { status: 400 }));
  const { rowCount } = await pool.query(`UPDATE services SET image_webp=NULL,image_size_bytes=NULL,image_updated_at=NULL,updated_at=NOW() WHERE tenant_id=$1 AND id=$2`, [auth.user.tenantId, id]);
  if (!rowCount) return securityHeaders(NextResponse.json({ error: "Serviço não encontrado." }, { status: 404 }));
  return securityHeaders(NextResponse.json({ success: true }));
}
