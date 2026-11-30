import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { pool } from "@/lib/db";
import { PLAN_BRANDING_CAPABILITIES } from "@/lib/types";
import { enforceRateLimit, rateLimitDimensions, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";
import { securityHeaders } from "@/lib/security";

const MAX_BYTES = 200_000;

function isWebp(bytes: Uint8Array): boolean {
  return bytes.length >= 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
}

export async function POST(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"]);
  if ("errorResponse" in auth) return auth.errorResponse;

  const rate = await enforceRateLimit(
    request,
    RATE_LIMITS.panelWrite,
    rateLimitDimensions(request,
      { type: "user", value: auth.user.id },
      { type: "tenant", value: auth.user.tenantId }
    )
  );
  if (!rate.allowed) return rateLimitResponse(rate);
  if (!pool) return securityHeaders(NextResponse.json({ error: "Não foi possível salvar a imagem agora. Tente novamente em instantes." }, { status: 503 }));

  const { rows: tenants } = await pool.query(
    `SELECT id, plan FROM tenants WHERE id = $1 LIMIT 1`,
    [auth.user.tenantId]
  );
  const tenant = tenants[0];
  if (!tenant) return securityHeaders(NextResponse.json({ error: "Estabelecimento não encontrado." }, { status: 404 }));

  if (!PLAN_BRANDING_CAPABILITIES[tenant.plan as keyof typeof PLAN_BRANDING_CAPABILITIES]?.customLogo) {
    return securityHeaders(NextResponse.json({
      error: "O upload de logo está disponível em todos os planos.",
      code: "PLAN_FEATURE_LOCKED",
    }, { status: 403 }));
  }

  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) {
    return securityHeaders(NextResponse.json({ error: "Envie uma imagem." }, { status: 400 }));
  }
  if (file.size <= 0 || file.size > MAX_BYTES) {
    return securityHeaders(NextResponse.json({ error: "A imagem deve ter no máximo 200 KB." }, { status: 400 }));
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isWebp(bytes)) {
    return securityHeaders(NextResponse.json({
      error: "A imagem deve ser enviada em WebP. O painel converte PNG/JPG automaticamente para manter o arquivo pequeno.",
    }, { status: 415 }));
  }

  await pool.query(
    `UPDATE tenants
        SET public_logo_webp = $2,
            public_logo_size_bytes = $3,
            public_logo_updated_at = NOW(),
            updated_at = NOW()
      WHERE id = $1`,
    [tenant.id, Buffer.from(bytes), bytes.byteLength]
  );

  return securityHeaders(NextResponse.json({
    success: true,
    sizeBytes: bytes.byteLength,
    logoUrl: `/api/public/${encodeURIComponent(auth.user.tenantSlug)}/branding/logo`,
  }));
}

export async function DELETE(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  if (!pool) return securityHeaders(NextResponse.json({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, { status: 503 }));

  const { rows } = await pool.query(
    `SELECT id, plan FROM tenants WHERE id = $1 LIMIT 1`,
    [auth.user.tenantId]
  );
  const tenant = rows[0];
  if (!tenant) return securityHeaders(NextResponse.json({ error: "Estabelecimento não encontrado." }, { status: 404 }));
  if (!PLAN_BRANDING_CAPABILITIES[tenant.plan as keyof typeof PLAN_BRANDING_CAPABILITIES]?.customLogo) {
    return securityHeaders(NextResponse.json({ error: "A logo personalizada está disponível em todos os planos.", code: "PLAN_FEATURE_LOCKED" }, { status: 403 }));
  }

  await pool.query(
    `UPDATE tenants
        SET public_logo_webp = NULL,
            public_logo_size_bytes = NULL,
            public_logo_updated_at = NULL,
            updated_at = NOW()
      WHERE id = $1`,
    [tenant.id]
  );
  return securityHeaders(NextResponse.json({ success: true }));
}
