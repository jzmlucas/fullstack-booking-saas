import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { pool } from "@/lib/db";
import { enforceRateLimit, RATE_LIMITS, rateLimitDimensions, rateLimitResponse } from "@/lib/rate-limit";
import { desconectar, getTenantWhatsappCredentials } from "@/lib/whatsapp";

async function authorize(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"]);
  if ("errorResponse" in auth) return { error: auth.errorResponse } as const;
  const limit = await enforceRateLimit(
    request,
    RATE_LIMITS.panelSensitive,
    rateLimitDimensions(request, { type: "user", value: auth.user.id }, { type: "tenant", value: auth.user.tenantId }),
  );
  if (!limit.allowed) return { error: rateLimitResponse(limit) } as const;
  if (!pool) return { error: NextResponse.json({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, { status: 503 }) } as const;
  return { tenantId: auth.user.tenantId } as const;
}

export async function DELETE(request: NextRequest) {
  const access = await authorize(request);
  if ("error" in access) return access.error;

  const credentials = await getTenantWhatsappCredentials(access.tenantId);
  if (credentials) {
    try {
      await desconectar(credentials.instanceName, credentials.instanceToken);
    } catch (error) {
      console.error("[WhatsApp] failed to disconnect before removing configured phone", {
        tenantId: access.tenantId,
        error: error instanceof Error ? error.message : "unknown",
      });
      return NextResponse.json({ error: "Não foi possível desconectar o WhatsApp. Tente novamente." }, { status: 502 });
    }
  }

  await pool!.query(
    `UPDATE tenants
        SET whatsapp_phone='', whatsapp_status='DESCONECTADO', whatsapp_connected_at=NULL,
            whatsapp_status_updated_at=NOW(), whatsapp_last_error=NULL, updated_at=NOW()
      WHERE id=$1`,
    [access.tenantId],
  );
  return NextResponse.json({ success: true });
}
