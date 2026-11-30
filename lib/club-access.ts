import { createHash, randomBytes } from "node:crypto";

export const clubToken = () => randomBytes(32).toString("base64url");
export const clubTokenHash = (value: string) => createHash("sha256").update(value).digest("hex");
export const isClubUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
export const isClubToken = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
