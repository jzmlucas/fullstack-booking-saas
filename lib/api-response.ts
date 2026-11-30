import { NextResponse } from "next/server";
import { securityHeaders } from "@/lib/security";

export function apiError(
  error: string,
  status: number,
  options?: { code?: string; requestId?: string; retryAfterSec?: number }
) {
  const headers: Record<string, string> = {};
  if (options?.retryAfterSec) headers["Retry-After"] = String(options.retryAfterSec);

  return securityHeaders(
    NextResponse.json(
      {
        error,
        ...(options?.code ? { code: options.code } : {}),
        ...(options?.requestId ? { requestId: options.requestId } : {}),
      },
      { status, headers }
    )
  );
}

export function apiInternalError(
  request: Request,
  fallback = "Ocorreu um erro interno. Tente novamente em alguns instantes."
) {
  const requestId = request.headers.get("x-request-id") || "sem-id";
  return apiError(fallback, 500, {
    code: "INTERNAL_ERROR",
    requestId,
  });
}
