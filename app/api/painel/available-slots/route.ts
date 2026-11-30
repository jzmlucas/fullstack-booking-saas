import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { enforceRateLimit, rateLimitResponse, rateLimitDimensions, RATE_LIMITS } from "@/lib/rate-limit";
import { calculateAvailableSlots } from "@/lib/slot-engine";
import { isoDateSchema, uuidSchema } from "@/lib/api-validation";

export async function GET(request: NextRequest) {
  const auth = await requireAuth(request, ["owner", "reception", "staff"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelExpensive, rateLimitDimensions(request,
    { type: "user", value: auth.user.id },
    { type: "tenant", value: auth.user.tenantId }
  ));
  if (!rate.allowed) return rateLimitResponse(rate);
  const { searchParams } = new URL(request.url);
  const date = isoDateSchema.safeParse(searchParams.get("date"));
  const serviceId = uuidSchema.safeParse(searchParams.get("serviceId"));
  const professionalId = uuidSchema.safeParse(searchParams.get("professionalId"));
  if (!date.success || !serviceId.success || !professionalId.success) {
    return NextResponse.json({ error: "Parâmetros de disponibilidade inválidos." }, { status: 400 });
  }
  if (auth.user.role === "staff") {
    const { pool } = await import("@/lib/db");
    if (!pool) return NextResponse.json({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, { status: 503 });
    const { rows } = await pool.query(
      `SELECT 1
         FROM professionals
        WHERE id = $1
          AND tenant_id = $2
          AND user_id = $3
          AND is_active = true
        LIMIT 1`,
      [professionalId.data, auth.user.tenantId, auth.user.id]
    );
    if (!rows[0]) {
      return NextResponse.json({ error: "Você não tem acesso a este profissional." }, { status: 403 });
    }
  }
  const slots = await calculateAvailableSlots({
    tenantId: auth.user.tenantId,
    serviceId: serviceId.data,
    professionalId: professionalId.data,
    dateString: date.data,
  });
  return NextResponse.json({ date: date.data, slots });
}
