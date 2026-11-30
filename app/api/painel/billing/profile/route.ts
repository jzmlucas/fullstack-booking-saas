import { claimAccountDocument } from "@/lib/account-document";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import {
  enforceRateLimit,
  rateLimitDimensions,
  RATE_LIMITS,
  rateLimitResponse,
} from "@/lib/rate-limit";
import { parseJson } from "@/lib/api-validation";
import { pool } from "@/lib/db";
import { isValidCpfCnpj, normalizeCpfCnpj } from "@/lib/document";

const ProfileSchema = z
  .object({
    document: z.string().trim().min(11).max(18),
  })
  .strict();

export async function GET(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"], { allowBilling: true });
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(
    request,
    RATE_LIMITS.panelSensitive,
    rateLimitDimensions(
      request,
      { type: "user", value: auth.user.id },
      { type: "tenant", value: auth.user.tenantId },
    ),
  );
  if (!rate.allowed) return rateLimitResponse(rate);
  if (!pool)
    return NextResponse.json(
      { error: "Serviço temporariamente indisponível. Tente novamente em instantes." },
      { status: 503 },
    );

  const { rows } = await pool.query(
    `SELECT billing_cpf_cnpj FROM tenants WHERE id = $1`,
    [auth.user.tenantId],
  );
  if (!rows[0])
    return NextResponse.json(
      { error: "Estabelecimento não encontrado." },
      { status: 404 },
    );

  const document = rows[0].billing_cpf_cnpj as string | null;
  return NextResponse.json({
    configured: Boolean(document),
    documentMasked: document ? `***${document.slice(-4)}` : null,
  });
}

export async function PUT(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"], { allowBilling: true });
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(
    request,
    RATE_LIMITS.billing,
    rateLimitDimensions(
      request,
      { type: "user", value: auth.user.id },
      { type: "tenant", value: auth.user.tenantId },
    ),
  );
  if (!rate.allowed) return rateLimitResponse(rate);
  if (!pool)
    return NextResponse.json(
      { error: "Serviço temporariamente indisponível. Tente novamente em instantes." },
      { status: 503 },
    );

  const parsed = await parseJson(request, ProfileSchema);
  if (!parsed.ok)
    return NextResponse.json({ error: parsed.error }, { status: 400 });

  const document = normalizeCpfCnpj(parsed.data.document);
  if (!isValidCpfCnpj(document)) {
    return NextResponse.json(
      {
        error: "Informe um CPF ou CNPJ válido.",
        code: "INVALID_BILLING_DOCUMENT",
      },
      { status: 422 },
    );
  }

  try {
    await claimAccountDocument(
      auth.user.accountId!,
      auth.user.userId!,
      document,
    );
  } catch (error: any) {
    if (error.code === "23505")
      return NextResponse.json(
        { error: "Este documento já pertence a uma conta." },
        { status: 409 },
      );
    if (error.message === "DOCUMENT_IMMUTABLE")
      return NextResponse.json(
        { error: "O CPF/CNPJ identifica a conta e não pode ser substituído." },
        { status: 409 },
      );
    if (error.message === "ACCOUNT_FORBIDDEN")
      return NextResponse.json(
        {
          error:
            "Somente o responsável pela conta pode configurar o documento.",
        },
        { status: 403 },
      );
    return NextResponse.json(
      { error: "Não foi possível salvar os dados." },
      { status: 500 },
    );
  }

  return NextResponse.json({
    success: true,
    configured: true,
    documentMasked: `***${document.slice(-4)}`,
    message: "Dados de cobrança salvos.",
  });
}
