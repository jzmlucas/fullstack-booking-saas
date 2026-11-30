import { z } from "zod";

export const uuidSchema = z.string().uuid();
export const slugSchema = z.string().trim().min(2).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "O endereço da página é inválido.");
export const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida.");
export const isoDateTimeSchema = z.string().datetime({ offset: true });
export const emailSchema = z.string().trim().toLowerCase().email().max(255);
export const passwordSchema = z.string()
  .min(12, "A senha deve ter pelo menos 12 caracteres.")
  .max(128)
  .refine(v => /[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v) && /[^A-Za-z0-9]/.test(v), "A senha deve conter maiúscula, minúscula, número e símbolo.");
export const phoneSchema = z.string().trim().min(8).max(30);
export const paginationLimitSchema = z.coerce.number().int().min(1).max(100);
export const paginationOffsetSchema = z.coerce.number().int().min(0).max(100000);

export const JSON_BODY_MAX_BYTES = 256 * 1024;

export async function parseJson<TSchema extends z.ZodTypeAny>(request: Request, schema: TSchema): Promise<{ ok: true; data: z.infer<TSchema> } | { ok: false; error: string }> {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) return { ok: false, error: "Não foi possível ler os dados enviados. Atualize a página e tente novamente." };
  try {
    const declaredLength = Number(request.headers.get("content-length") || 0);
    if (declaredLength > JSON_BODY_MAX_BYTES) {
      return { ok: false, error: "Os dados enviados são grandes demais. Revise e tente novamente." };
    }

    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > JSON_BODY_MAX_BYTES) {
      return { ok: false, error: "Os dados enviados são grandes demais. Revise e tente novamente." };
    }

    const body = JSON.parse(raw);
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message;
      const isTechnical = !message || /^(invalid|too small|too big|expected|unrecognized|not )\b/i.test(message);
      return { ok: false, error: isTechnical ? "Confira os dados informados e tente novamente." : message };
    }
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, error: "Não foi possível ler os dados enviados. Atualize a página e tente novamente." };
  }
}

export function queryValue<T extends z.ZodTypeAny>(value: string | null, schema: T, label: string): z.infer<T> {
  const parsed = schema.safeParse(value ?? undefined);
  if (!parsed.success) throw new Error(`${label} inválido.`);
  return parsed.data;
}
