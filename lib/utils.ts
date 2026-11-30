import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatBRL(cents?: number | null): string {
  const value = typeof cents === "number" && Number.isFinite(cents) ? cents : 0;
  return (value / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

export function formatPhone(phone?: string | null): string {
  if (phone == null || phone === "") return "—";
  const digits = String(phone).replace(/\D/g, "");
  if (digits.length === 11) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  }
  if (digits.length === 13 && digits.startsWith("55")) {
    const d = digits.slice(2);
    return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  }
  if (digits.length === 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return String(phone);
}

export function normalizePhoneE164(phone?: string | null): string {
  if (phone == null || phone === "") return "";
  const normalized = normalizeBrazilianPhone(phone);
  return normalized ? `+${normalized}` : "";
}

/** Normalize a Brazilian phone to country code + national number without losing digits.
 * A leading 55 is treated as country code only when the input has 12/13 digits;
 * a 10/11-digit number starting with DDD 55 remains a national number.
 */
export function normalizeBrazilianPhone(phone?: string | null): string {
  if (phone == null || phone === "") return "";
  let digits = String(phone).replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) {
    digits = digits.slice(2);
  }
  if (digits.length === 10 || digits.length === 11) return "55" + digits;
  throw new Error("WhatsApp inválido");
}

/** WhatsApp/Evolution API use the country code without a leading plus sign. */
export function normalizeWhatsAppPhone(phone?: string | null): string {
  return normalizeBrazilianPhone(phone);
}

export const RESERVED_SLUGS = [
  "admin",
  "login",
  "api",
  "precos",
  "app",
  "painel",
  "cadastro",
  "auth",
  "meu-agendamento",
  "dashboard",
  "configuracoes",
  "termos",
  "privacidade",
  "ajuda",
  "suporte",
  "webhook",
  "webhooks",
  "static",
  "public",
  "status", "estabelecimentos", "conta", "novo", "agenda", "metricas", "servicos", "profissionais", "clientes", "whatsapp", "plano", "onboarding"
];

export function isValidSlug(slug: string): { valid: boolean; error?: string } {
  if (!slug || slug.length < 3 || slug.length > 30) {
    return { valid: false, error: "O endereço deve ter entre 3 e 30 caracteres." };
  }
  if (!/^[a-z0-9-]+$/.test(slug)) {
    return { valid: false, error: "Use apenas letras minúsculas, números e hífens." };
  }
  if (slug.startsWith("-") || slug.endsWith("-")) {
    return { valid: false, error: "O endereço não pode começar nem terminar com hífen." };
  }
  if (RESERVED_SLUGS.includes(slug.toLowerCase())) {
    return { valid: false, error: "Este endereço é reservado pelo sistema." };
  }
  return { valid: true };
}

/**
 * Converte erros internos da API em mensagens seguras para o cliente.
 * Nunca expõe err.message, SQL, nomes de tabelas ou constraints do PostgreSQL.
 */
export function publicApiErrorMessage(error: unknown, fallback: string): string {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code ?? "")
      : "";

  switch (code) {
    case "23505":
      return "Já existe um registro com esses dados.";
    case "23503":
      return "Não é possível concluir a operação porque existem dados relacionados.";
    case "23514":
      return "Os dados informados não são válidos.";
    case "23P01":
      return "O horário informado entra em conflito com outro agendamento.";
    case "57014":
      return "A operação demorou demais. Tente novamente.";
    default:
      return fallback;
  }
}
