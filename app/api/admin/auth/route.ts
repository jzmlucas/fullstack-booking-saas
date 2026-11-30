import { NextRequest, NextResponse } from "next/server";
import { parseJson } from "@/lib/api-validation";
import { authenticateAdmin, clearAdminCookie, isAdminAuthenticated } from "@/lib/admin-auth";
import { securityHeaders } from "@/lib/security";
import { z } from "zod";

const LoginSchema = z.object({ username: z.string().trim().min(1).max(80), password: z.string().min(1).max(1024) }).strict();

export async function GET(request: NextRequest) {
  return securityHeaders(NextResponse.json({ authenticated: isAdminAuthenticated(request) }, { headers: { "Cache-Control": "private, no-store" } }));
}

export async function POST(request: NextRequest) {
  if (!process.env.FOLHAAGENDA_ADMIN_PASSWORD) return securityHeaders(NextResponse.json({ error: "Acesso administrativo não configurado neste ambiente." }, { status: 503 }));
  const parsed = await parseJson(request, LoginSchema);
  if (!parsed.ok) return securityHeaders(NextResponse.json({ error: parsed.error }, { status: 400 }));
  return authenticateAdmin(request, parsed.data.username, parsed.data.password);
}

export async function DELETE() {
  return clearAdminCookie(NextResponse.json({ success: true }));
}
