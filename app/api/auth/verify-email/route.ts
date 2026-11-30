import { NextRequest, NextResponse } from "next/server";
import { securityHeaders } from "@/lib/security";
import { parseJson } from "@/lib/api-validation";
import { verifyEmailToken } from "@/lib/email-verification";
import { z } from "zod";

const Schema = z.object({ token: z.string().min(32).max(256) }).strict();

export async function POST(request: NextRequest) {
  const parsed = await parseJson(request, Schema);

  if (!parsed.ok) {
    return securityHeaders(
      NextResponse.json({ error: parsed.error }, { status: 400 })
    );
  }

  const result = await verifyEmailToken(parsed.data.token);

  if (!result.ok) {
    return securityHeaders(
      NextResponse.json({ error: result.error }, { status: 400 })
    );
  }

  return securityHeaders(
    NextResponse.json({
      success: true,
      message: result.message,
      email: result.email,
      redirectUrl: `/${result.tenantSlug}`,
    })
  );
}
