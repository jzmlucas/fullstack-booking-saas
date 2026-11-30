import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { pool } from "@/lib/db";
import { enforceRateLimit, rateLimitDimensions, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";
import { securityHeaders } from "@/lib/security";

const MAX_BYTES = 100_000;
const MAX_IMAGES = 6;

function galleryUnavailable(error: unknown) {
  return (error as { code?: string })?.code === "42P01";
}

function schemaResponse() {
  return securityHeaders(NextResponse.json({ error: "A galeria ainda não foi habilitada no banco. Aplique a migration 063_tenant_gallery.sql e tente novamente.", code: "GALLERY_SCHEMA_MISSING" }, { status: 503 }));
}

function isWebp(bytes: Uint8Array): boolean {
  return bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
}

export async function GET(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  if (!pool) return securityHeaders(NextResponse.json({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, { status: 503 }));
  let result;
  try { result = await pool.query(
    `SELECT id, position, size_bytes, updated_at
       FROM tenant_gallery_images WHERE tenant_id = $1 ORDER BY position, id`,
    [auth.user.tenantId]
  ); } catch (error) { if (galleryUnavailable(error)) return schemaResponse(); throw error; }
  const rows = result.rows;
  return securityHeaders(NextResponse.json({ images: rows.map((row) => ({ ...row, url: `/api/public/${encodeURIComponent(auth.user.tenantSlug)}/gallery/${row.id}?v=${new Date(row.updated_at).getTime()}` })), maxImages: MAX_IMAGES }));
}

export async function POST(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelWrite, rateLimitDimensions(request, { type: "user", value: auth.user.id }, { type: "tenant", value: auth.user.tenantId }));
  if (!rate.allowed) return rateLimitResponse(rate);
  if (!pool) return securityHeaders(NextResponse.json({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, { status: 503 }));

  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return securityHeaders(NextResponse.json({ error: "Envie uma imagem." }, { status: 400 }));
  if (file.size <= 0 || file.size > MAX_BYTES) return securityHeaders(NextResponse.json({ error: "A imagem deve ter no máximo 100 KB." }, { status: 400 }));
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isWebp(bytes)) return securityHeaders(NextResponse.json({ error: "A imagem deve ser convertida para WebP no navegador." }, { status: 415 }));

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT id FROM tenants WHERE id=$1 FOR UPDATE", [auth.user.tenantId]);
    let existing: Array<{ id: string; position: number }>;
    try {
      const result = await client.query("SELECT id, position FROM tenant_gallery_images WHERE tenant_id=$1 ORDER BY position, id FOR UPDATE", [auth.user.tenantId]);
      existing = result.rows;
    } catch (error) {
      await client.query("ROLLBACK");
      if (galleryUnavailable(error)) return schemaResponse();
      throw error;
    }
    if (existing.length >= MAX_IMAGES) {
      await client.query("ROLLBACK");
      return securityHeaders(NextResponse.json({ error: "A galeria permite até 6 fotos." }, { status: 409 }));
    }
    const occupiedPositions = new Set(existing.map((row) => Number(row.position)));
    const position = Array.from({ length: MAX_IMAGES }, (_, index) => index).find((index) => !occupiedPositions.has(index));
    if (position === undefined) {
      await client.query("ROLLBACK");
      return securityHeaders(NextResponse.json({ error: "A galeria permite até 6 fotos." }, { status: 409 }));
    }
    const { rows } = await client.query(
      `INSERT INTO tenant_gallery_images (tenant_id, image_webp, size_bytes, position)
       VALUES ($1, $2, $3, $4) RETURNING id, position, size_bytes, updated_at`,
      [auth.user.tenantId, Buffer.from(bytes), bytes.byteLength, position]
    );
    await client.query("COMMIT");
    const image = rows[0];
    return securityHeaders(NextResponse.json({ success: true, image: { ...image, url: `/api/public/${encodeURIComponent(auth.user.tenantSlug)}/gallery/${image.id}?v=${new Date(image.updated_at).getTime()}` } }, { status: 201 }));
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    if (galleryUnavailable(error)) return schemaResponse();
    throw error;
  } finally {
    client.release();
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelWrite, rateLimitDimensions(request, { type: "user", value: auth.user.id }, { type: "tenant", value: auth.user.tenantId }));
  if (!rate.allowed) return rateLimitResponse(rate);
  if (!pool) return securityHeaders(NextResponse.json({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, { status: 503 }));
  const id = new URL(request.url).searchParams.get("id") || "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return securityHeaders(NextResponse.json({ error: "Foto inválida." }, { status: 400 }));
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT id FROM tenants WHERE id=$1 FOR UPDATE", [auth.user.tenantId]);
    const { rowCount } = await client.query("DELETE FROM tenant_gallery_images WHERE tenant_id=$1 AND id=$2", [auth.user.tenantId, id]);
    await client.query("COMMIT");
    return securityHeaders(NextResponse.json({ success: true, removed: (rowCount ?? 0) > 0 }));
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    if (galleryUnavailable(error)) return schemaResponse();
    throw error;
  } finally {
    client.release();
  }
}
