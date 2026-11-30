import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { securityHeaders } from "@/lib/security";

export const dynamic = "force-dynamic";

export async function GET() {
  const startedAt = Date.now();
  try {
    if (!pool) {
      return securityHeaders(
        NextResponse.json(
          { status: "error", code: "DATABASE_NOT_CONFIGURED", error: "PostgreSQL não está configurado.", requestDurationMs: Date.now() - startedAt },
          { status: 503 }
        )
      );
    }

    await pool.query("SELECT 1");
    return securityHeaders(
      NextResponse.json({
        status: "ok",
        database: "ok",
        version: process.env.APP_VERSION || "unknown",
        requestDurationMs: Date.now() - startedAt,
      })
    );
  } catch (error: any) {
    console.error("[health]", error);
    return securityHeaders(
      NextResponse.json(
        {
          status: "error",
          code: "DATABASE_UNAVAILABLE",
          error: "Aplicação iniciada, mas o PostgreSQL ainda não está disponível.",
          requestDurationMs: Date.now() - startedAt,
        },
        { status: 503 }
      )
    );
  }
}
