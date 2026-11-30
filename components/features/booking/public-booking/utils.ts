import { normalizeWhatsAppPhone } from "@/lib/utils";

export const SERVICES_PER_PAGE = 6;

export async function readApiResponse<T = any>(res: Response): Promise<T> {
  const contentType = res.headers.get("content-type") || "";
  if (contentType.toLowerCase().includes("application/json")) {
    try {
      return (await res.json()) as T;
    } catch {
      return { error: "Não foi possível carregar os horários agora. Tente novamente em instantes." } as T;
    }
  }

  return { error: "Não foi possível concluir sua solicitação agora. Tente novamente em instantes." } as T;
}

export function whatsappUrlFor(phone: unknown): string | null {
  if (typeof phone !== "string" || !phone.trim()) return null;
  try {
    return `https://wa.me/${normalizeWhatsAppPhone(phone)}`;
  } catch {
    return null;
  }
}

export function todayInTimezone(timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function businessStatusToday(
  hours: Array<{ day_of_week: number; is_open: boolean; open_time?: string | null; close_time?: string | null }>,
  timeZone: string
): string | null {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(values.weekday);
  const today = hours.find((item) => Number(item.day_of_week) === day);
  if (!today) return null;
  if (!today.is_open || !today.open_time || !today.close_time) return "Fechado hoje";
  const start = today.open_time.slice(0, 5);
  const end = today.close_time.slice(0, 5);
  const current = `${values.hour}:${values.minute}`;
  return `${current >= start && current < end ? "Aberto agora" : "Hoje"} · ${start}–${end}`;
}

export function normalizeServiceSearch(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").trim();
}
