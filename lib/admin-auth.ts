import { createHmac, createHash, randomBytes, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { clientIpFrom, securityHeaders } from "@/lib/security";
import { consumeAuthRateLimit } from "@/lib/auth-rate-limit";

const COOKIE = "fa_admin_session";
const SESSION_TTL_SECONDS = 8 * 60 * 60;

function passwordMatches(candidate: string): boolean {
  const expected = process.env.FOLHAAGENDA_ADMIN_PASSWORD;
  if (!expected || !candidate || Buffer.byteLength(candidate) > 1024) return false;
  const a = createHash("sha256").update(candidate).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export async function authenticateAdmin(request: NextRequest, username: string, password: string) {
  const allowed = await consumeAuthRateLimit([`admin-login-ip:${clientIpFrom(request)}`, `admin-login-user:${username.toLowerCase()}`], 5);
  if (!allowed.ok) return securityHeaders(NextResponse.json({ error: "Muitas tentativas de acesso. Aguarde antes de tentar novamente." }, { status: 429, headers: { "Retry-After": String(allowed.retryAfterSec) } }));
  if (username !== "admin" || !passwordMatches(password)) return securityHeaders(NextResponse.json({ error: "Usuário ou senha incorretos." }, { status: 401 }));
  const nonce = randomBytes(32).toString("base64url");
  const signature = createHmac("sha256", process.env.FOLHAAGENDA_ADMIN_PASSWORD!).update(nonce).digest("base64url");
  const token = `${nonce}.${signature}`;
  const response = NextResponse.json({ authenticated: true, redirectUrl: "/admin" });
  response.cookies.set(COOKIE, token, { path: "/", httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", maxAge: SESSION_TTL_SECONDS });
  return securityHeaders(response);
}

export function isAdminAuthenticated(request: NextRequest): boolean {
  const token = request.cookies.get(COOKIE)?.value || "";
  const secret = process.env.FOLHAAGENDA_ADMIN_PASSWORD;
  if (!secret || !/^[A-Za-z0-9_-]{40,60}\.[A-Za-z0-9_-]{40,60}$/.test(token)) return false;
  const [nonce, signature] = token.split(".");
  const expected = createHmac("sha256", secret).update(nonce).digest();
  let supplied: Buffer;
  try { supplied = Buffer.from(signature, "base64url"); } catch { return false; }
  return supplied.length === expected.length && timingSafeEqual(expected, supplied);
}

export function clearAdminCookie(response: NextResponse) {
  response.cookies.set(COOKIE, "", { path: "/", httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", maxAge: 0 });
  return securityHeaders(response);
}
