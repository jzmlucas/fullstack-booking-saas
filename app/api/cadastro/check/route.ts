import { NextRequest, NextResponse } from "next/server";

import { pool } from "@/lib/db";
import { securityHeaders } from "@/lib/security";
import { isValidCpfCnpj, normalizeCpfCnpj } from "@/lib/document";

type CheckKind = "email" | "document" | "phone";

function response(body: Record<string, unknown>, status = 200) {
  return securityHeaders(NextResponse.json(body, { status }));
}

export async function GET(request: NextRequest) {
  if (!pool) return response({ available: false, error: "Serviço indisponível." }, 503);

  const kind = request.nextUrl.searchParams.get("kind") as CheckKind | null;
  const raw = request.nextUrl.searchParams.get("value")?.trim() || "";
  if (!kind || !raw) return response({ available: false, error: "Dados insuficientes." });

  try {
    if (kind === "email") {
      const email = raw.toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(email)) return response({ available: true, pending: true });
      const { rowCount } = await pool.query("SELECT 1 FROM account_users WHERE lower(email)=$1 LIMIT 1", [email]);
      return response({ available: !rowCount, conflict: rowCount ? "email" : undefined, message: rowCount ? "Este e-mail já está cadastrado." : "E-mail disponível." });
    }

    if (kind === "document") {
      const document = normalizeCpfCnpj(raw);
      if (!isValidCpfCnpj(document)) return response({ available: true, pending: true });
      const { rowCount } = await pool.query("SELECT 1 FROM account_document_claims WHERE document=$1 UNION ALL SELECT 1 FROM accounts WHERE document=$1 LIMIT 1", [document]);
      return response({ available: !rowCount, conflict: rowCount ? "document" : undefined, message: rowCount ? "Este CPF ou CNPJ já está vinculado a uma conta." : "Documento disponível." });
    }

    if (kind === "phone") {
      const phone = raw.replace(/\D/g, "");
      if (phone.length < 10) return response({ available: true, pending: true });
      const { rowCount } = await pool.query("SELECT 1 FROM tenants WHERE regexp_replace(coalesce(contact_phone,''),'\\D','','g')=$1 LIMIT 1", [phone]);
      return response({ available: !rowCount, conflict: rowCount ? "phone" : undefined, message: rowCount ? "Este WhatsApp já está cadastrado para um proprietário." : "WhatsApp disponível." });
    }

    return response({ available: false, error: "Tipo de verificação inválido." });
  } catch (error) {
    console.error("[cadastro check]", error);
    return response({ available: false, error: "Não foi possível verificar agora." }, 503);
  }
}
