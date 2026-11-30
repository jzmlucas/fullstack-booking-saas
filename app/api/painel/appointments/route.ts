import { NextRequest, NextResponse } from "next/server";
import { db, pool } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { enforceRateLimit, rateLimitResponse, rateLimitDimensions, RATE_LIMITS } from "@/lib/rate-limit";
import { BookingEngine } from "@/lib/core/booking-engine";
import { parseJson } from "@/lib/api-validation";
import { AppointmentCreateSchema, AppointmentPatchSchema, AppointmentQuerySchema, IdSchema } from "@/lib/schemas";
import { publicApiErrorMessage } from "@/lib/utils";
import { syncClubCreditsAfterStatus } from "@/lib/club-appointment-sync";
import { enqueueWhatsApp } from "@/lib/whatsapp-jobs";

export async function GET(request: NextRequest) {
  const auth = await requireAuth(request, ["owner", "reception", "staff"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelExpensive, rateLimitDimensions(request,
    { type: "user", value: auth.user.id },
    { type: "tenant", value: auth.user.tenantId }
  ));
  if (!rate.allowed) return rateLimitResponse(rate);

  const { searchParams } = new URL(request.url);
  const parsedQuery = AppointmentQuerySchema.safeParse({
    date: searchParams.get("date") || undefined,
    professionalId: searchParams.get("professionalId") || undefined,
    serviceId: searchParams.get("serviceId") || undefined,
    status: searchParams.get("status") || "all",
    query: searchParams.get("query") || undefined,
  });
  if (!parsedQuery.success) return NextResponse.json({ error: "Filtros de agenda inválidos." }, { status: 400 });
  const { date, professionalId, serviceId, status, query, limit, offset } = parsedQuery.data;

  if (pool) {
    const { rows: tenantRows } = await pool.query<{ timezone: string; slot_step_minutes: 15 | 30 }>(`SELECT timezone, slot_step_minutes FROM tenants WHERE id = $1 LIMIT 1`, [auth.user.tenantId]);
    const params: unknown[] = [auth.user.tenantId];
    const where = ["a.tenant_id = $1"];
    if (auth.user.role === "staff") {
      where.push("p.user_id = $2");
      params.push(auth.user.id);
    }

    if (date) {
      params.push(date);
      where.push(`(a.start_at AT TIME ZONE t.timezone)::date = $${params.length}::date`);
    }
    if (professionalId && professionalId !== "all") {
      params.push(professionalId);
      where.push(`a.professional_id = $${params.length}`);
    }
    if (serviceId && serviceId !== "all") {
      params.push(serviceId);
      where.push(`a.service_id = $${params.length}`);
    }
    if (status !== "all") {
      params.push(status);
      where.push(`a.status = $${params.length}`);
    }
    if (query) {
      params.push(`%${query}%`);
      where.push(`(c.name ILIKE $${params.length} OR c.phone ILIKE $${params.length} OR a.service_name ILIKE $${params.length})`);
    }

    const { rows } = await pool.query(
      `SELECT a.id, a.tenant_id, a.professional_id, a.service_id, a.customer_id,
              a.start_at, a.end_at, a.service_name, a.duration_minutes, a.price_cents,
              a.service_version, a.status, a.hold_expires_at, a.notes,
              a.created_at, a.updated_at,
              p.name AS professional_name,
              c.name AS customer_name, c.phone AS customer_phone, c.email AS customer_email
         FROM appointments a
         JOIN professionals p ON p.id = a.professional_id
         JOIN tenants t ON t.id = a.tenant_id
         LEFT JOIN customers c ON c.id = a.customer_id
        WHERE ${where.join(" AND ")}
        ORDER BY a.start_at ASC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit + 1, offset]
    );
    const page = rows.slice(0, limit);
    return NextResponse.json({
      appointments: page,
      timezone: tenantRows[0]?.timezone || "America/Sao_Paulo",
      slotStepMinutes: tenantRows[0]?.slot_step_minutes || 30,
      pagination: { limit, offset, hasMore: rows.length > limit },
    });
  }

  let list = db.appointments.filter((a) => a.tenant_id === auth.user.tenantId);
  if (auth.user.role === "staff") {
    const profIds = new Set(db.professionals.filter((p) => p.tenant_id === auth.user.tenantId && p.user_id === auth.user.id).map((p) => p.id));
    list = list.filter((a) => profIds.has(a.professional_id));
  }
  if (date) {
    list = list.filter((a) => a.start_at.startsWith(date));
  }
  if (professionalId && professionalId !== "all") {
    list = list.filter((a) => a.professional_id === professionalId);
  }
  if (serviceId && serviceId !== "all") list = list.filter((a) => a.service_id === serviceId);
  if (status !== "all") list = list.filter((a) => a.status === status);
  if (query) {
    const normalizedQuery = query.toLocaleLowerCase();
    list = list.filter((a) => `${a.customer_name || ""} ${a.customer_phone || ""} ${a.service_name || ""}`.toLocaleLowerCase().includes(normalizedQuery));
  }
  list.sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());
  const paged = list.slice(offset, offset + limit);
  return NextResponse.json({
    appointments: paged,
    timezone: db.tenants.find((tenant) => tenant.id === auth.user.tenantId)?.timezone || "America/Sao_Paulo",
    slotStepMinutes: db.tenants.find((tenant) => tenant.id === auth.user.tenantId)?.slot_step_minutes || 30,
    pagination: { limit, offset, hasMore: offset + limit < list.length },
  });
}

/**
 * PATCH:
 * - { id, status } => mudança de status
 * - { id, startAt, professionalId?, serviceId?, serviceVersion? } => reagendamento
 *
 * Toda alteração que pode ocupar uma vaga passa pelo BookingEngine.
 */
export async function PATCH(request: NextRequest) {
  // Profissionais também podem registrar o resultado do atendimento; alterar
  // data/profissional continua restrito a owner e reception abaixo.
  const auth = await requireAuth(request, ["owner", "reception", "staff"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelWrite, rateLimitDimensions(request,
    { type: "user", value: auth.user.id },
    { type: "tenant", value: auth.user.tenantId }
  ));
  if (!rate.allowed) return rateLimitResponse(rate);

  try {
    const parsed = await parseJson(request, AppointmentPatchSchema);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const { id, status, startAt, professionalId, serviceId, serviceVersion } = parsed.data;

    if (status !== undefined && startAt === undefined) {
      if (!["confirmed", "completed", "no_show", "cancelled"].includes(status)) {
        return NextResponse.json({ error: "Escolha uma situação válida." }, { status: 400 });
      }

      const result = await BookingEngine.updateStatus(
        auth.user.tenantId,
        id,
        status
      );

      if (!result.success) {
        return NextResponse.json(
          { error: result.errorMessage, code: result.errorCode },
          { status: result.errorCode === "SLOT_TAKEN" ? 409 : 400 }
        );
      }

      const clubSync = pool && (status === "completed" || status === "cancelled" || status === "no_show")
        ? await syncClubCreditsAfterStatus(pool, auth.user.tenantId, id, status)
            .catch((error: unknown) => {
              console.error("[appointments status club sync]", { appointmentId: id, tenantId: auth.user.tenantId, status, error });
              return { processed: 0, failures: [error instanceof Error ? error.message : "Erro de sincronização"] };
            })
        : { processed: 0, failures: [] as string[] };
      if (status === "cancelled") {
        enqueueWhatsApp("cancellation", { tenantId: auth.user.tenantId, appointmentId: id, kind: "cancellation", priority: 3 }, { priority: 3, jobId: `cancellation-${id}` }).catch((error) => console.error("[appointments cancellation message]", error));
      }
      return NextResponse.json({
        success: true,
        appointment: result.data,
        clubCreditSync: { processed: clubSync.processed, needsRetry: clubSync.failures.length > 0 },
      });
    }

    if (typeof startAt === "string") {
      if (auth.user.role !== "owner" && auth.user.role !== "reception") {
        return NextResponse.json(
          { error: "Você não tem permissão para reagendar agendamentos.", code: "FORBIDDEN" },
          { status: 403 }
        );
      }
      const result = await BookingEngine.rescheduleAtomic({
        tenantId: auth.user.tenantId,
        appointmentId: id,
        newProfessionalId:
          typeof professionalId === "string" ? professionalId : undefined,
        newServiceId:
          typeof serviceId === "string" ? serviceId : undefined,
        newStartAt: startAt,
        serviceVersion:
          serviceVersion === undefined ? undefined : Number(serviceVersion),
        initiatedByStaff: true,
      });

      if (!result.success) {
        const statusCode =
          result.errorCode === "SLOT_TAKEN" || result.errorCode === "TIME_OFF"
            ? 409
            : result.errorCode === "INVALID_DATA" || result.errorCode === "OUTSIDE_SCHEDULE"
              ? 400
              : 409;

        return NextResponse.json(
          { error: result.errorMessage, code: result.errorCode },
          { status: statusCode }
        );
      }

      return NextResponse.json({
        success: true,
        appointment: result.data,
      });
    }

    return NextResponse.json(
      { error: "Informe status ou startAt para atualizar o agendamento" },
      { status: 400 }
    );
  } catch (err: any) {
    console.error("[appointments PATCH]", err);
    return NextResponse.json(
      { error: publicApiErrorMessage(err, "Erro ao atualizar agendamento.") },
      { status: 500 }
    );
  }
}

/** POST: criar agendamento manual pelo painel. */
export async function POST(request: NextRequest) {
  const auth = await requireAuth(request, ["owner", "reception"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelCreate, rateLimitDimensions(request,
    { type: "user", value: auth.user.id },
    { type: "tenant", value: auth.user.tenantId }
  ));
  if (!rate.allowed) return rateLimitResponse(rate);
  const hourlyRate = await enforceRateLimit(request, RATE_LIMITS.appointmentCreateHourly, rateLimitDimensions(request,
    { type: "user", value: auth.user.id },
    { type: "tenant", value: auth.user.tenantId }
  ));
  if (!hourlyRate.allowed) return rateLimitResponse(hourlyRate);

  try {
    const parsed = await parseJson(request, AppointmentCreateSchema);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const { professionalId, serviceId, startAt, customerName, customerPhone, customerEmail, notes, idempotencyKey } = parsed.data;
    const requestIdempotencyKey =
      idempotencyKey ||
      request.headers.get("Idempotency-Key")?.trim() ||
      undefined;

    const result = await BookingEngine.createManualBooking({
      tenantId: auth.user.tenantId,
      professionalId,
      serviceId,
      startAt,
      customerName,
      customerPhone,
      customerEmail,
      notes,
      idempotencyKey: requestIdempotencyKey,
    });

    if (!result.success) {
      const statusCode =
        result.errorCode === "SLOT_TAKEN" || result.errorCode === "TIME_OFF"
          ? 409
          : result.errorCode === "INVALID_DATA" ||
              result.errorCode === "OUTSIDE_SCHEDULE"
            ? 400
            : 500;

      return NextResponse.json(
        { error: result.errorMessage, code: result.errorCode },
        { status: statusCode }
      );
    }

    return NextResponse.json({
      success: true,
      appointment: result.data,
    });
  } catch (err: any) {
    console.error("[appointments POST]", err);
    return NextResponse.json(
      { error: publicApiErrorMessage(err, "Erro ao criar agendamento") },
      { status: 500 }
    );
  }
}


/** DELETE: remove definitivamente um agendamento do tenant. */
export async function DELETE(request: NextRequest) {
  const auth = await requireAuth(request, ["owner", "reception"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelWrite, rateLimitDimensions(request,
    { type: "user", value: auth.user.id },
    { type: "tenant", value: auth.user.tenantId }
  ));
  if (!rate.allowed) return rateLimitResponse(rate);

  try {
    const parsed = await parseJson(request, IdSchema);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const result = await BookingEngine.deleteAppointment(
      auth.user.tenantId,
      parsed.data.id,
      auth.user.id
    );

    if (!result.success) {
      const status = result.errorCode === "INVALID_DATA" ? 404 : 409;
      return NextResponse.json(
        { error: result.errorMessage, code: result.errorCode },
        { status }
      );
    }

    return NextResponse.json({ success: true, appointment: result.data });
  } catch (err) {
    console.error("[appointments DELETE]", err);
    return NextResponse.json(
      { error: "Não foi possível excluir o agendamento." },
      { status: 500 }
    );
  }
}
