import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { bookingActorFromRequest, clientIpFrom } from "@/lib/security";

export type RateLimitDimension = {
  type: "ip" | "user" | "tenant" | "account" | "token" | "actor";
  value: string;
};

export type RateLimitPolicy = {
  name: string;
  limit: number;
  windowSeconds: number;
  dimensionLimits?: Partial<Record<RateLimitDimension["type"], number>>;
  dimensions?: RateLimitDimension[];
};


export const RATE_LIMITS = {
  publicRead: { name: "public-read", limit: 60, windowSeconds: 60, dimensionLimits: { ip: 600 } },
  publicExpensiveRead: { name: "public-expensive-read", limit: 30, windowSeconds: 60, dimensionLimits: { ip: 180 } },
  publicSearch: { name: "public-search", limit: 12, windowSeconds: 10 * 60, dimensionLimits: { ip: 180 } },
  publicManage: { name: "public-manage", limit: 30, windowSeconds: 60, dimensionLimits: { ip: 180 } },
  publicBook: { name: "public-book", limit: 30, windowSeconds: 15 * 60, dimensionLimits: { ip: 300 } },
  panelRead: { name: "panel-read", limit: 120, windowSeconds: 60, dimensionLimits: { ip: 600, tenant: 1200 } },
  panelWrite: { name: "panel-write", limit: 30, windowSeconds: 60, dimensionLimits: { ip: 150, tenant: 300 } },
  panelExpensive: { name: "panel-expensive", limit: 30, windowSeconds: 60, dimensionLimits: { ip: 150, tenant: 300 } },
  panelCreate: { name: "panel-create", limit: 10, windowSeconds: 60, dimensionLimits: { ip: 50, tenant: 100 } },
  appointmentCreateHourly: { name: "appointment-create-hourly", limit: 100, windowSeconds: 60 * 60, dimensionLimits: { ip: 500, tenant: 1000 } },
  panelSensitive: { name: "panel-sensitive", limit: 10, windowSeconds: 60, dimensionLimits: { ip: 50, tenant: 100 } },
  billing: { name: "billing", limit: 3, windowSeconds: 15 * 60, dimensionLimits: { ip: 15, tenant: 30 } },
  demo: { name: "demo", limit: 3, windowSeconds: 60 * 60 },
  webhook: { name: "webhook", limit: 120, windowSeconds: 60 },
} as const;

export type RateLimitResult =
  | { allowed: true; limit: number; remaining: number; retryAfterSec: number }
  | { allowed: false; limit: number; remaining: 0; retryAfterSec: number };

function hashKey(value: string) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function makeKey(policy: RateLimitPolicy, dimension: RateLimitDimension) {
  return hashKey(`api:${policy.name}:${dimension.type}:${dimension.value}`);
}

export function rateLimitResponse(result: Extract<RateLimitResult, { allowed: false }>) {
  return NextResponse.json(
    {
      error: "Muitas requisições. Aguarde antes de tentar novamente.",
      code: "RATE_LIMITED",
      retryAfterSec: result.retryAfterSec,
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(result.retryAfterSec),
        "X-RateLimit-Limit": String(result.limit),
        "X-RateLimit-Remaining": "0",
      },
    }
  );
}

export function rateLimitDimensions(
  request: NextRequest,
  ...dimensions: RateLimitDimension[]
): RateLimitDimension[] {
  const ip = clientIpFrom(request);
  return [
    ...(ip !== "untrusted-proxy" && ip !== "unknown" ? [{ type: "ip" as const, value: ip }] : []),
    ...dimensions,
  ];
}

/** Public traffic must never consume another establishment's counters. */
export function publicRateLimitDimensions(
  request: NextRequest,
  tenantId: string,
  ...dimensions: RateLimitDimension[]
): RateLimitDimension[] {
  if (!tenantId) throw new Error("Tenant obrigatório para limite público.");
  const ip = clientIpFrom(request);
  const actor = bookingActorFromRequest(request);
  const subjects: RateLimitDimension[] = [
    { type: "actor", value: actor.actorId },
    ...(ip !== "untrusted-proxy" && ip !== "unknown" ? [{ type: "ip" as const, value: ip }] : []),
    ...dimensions,
  ];
  const unique = new Map<string, RateLimitDimension>();
  for (const dimension of subjects.filter((subject) => subject.value)) {
    const scoped = {
      ...dimension,
      value: `${tenantId}:${dimension.value}`,
    };
    unique.set(`${scoped.type}:${scoped.value}`, scoped);
  }
  return [...unique.values()];
}

export async function enforceRateLimit(
  request: NextRequest,
  policy: RateLimitPolicy,
  dimensions = rateLimitDimensions(request)
): Promise<RateLimitResult> {
  const normalized = [...dimensions]
    .filter((d) => d.value)
    .map((d) => ({ ...d, value: d.value.slice(0, 256) }))
    .sort((a, b) => `${a.type}:${a.value}`.localeCompare(`${b.type}:${b.value}`));

  if (!pool) {
    // O projeto possui fallback em memória para desenvolvimento. Em produção,
    // sem armazenamento compartilhado, falhamos fechado nos endpoints protegidos.
    if (process.env.NODE_ENV === "production") {
      return { allowed: false, limit: policy.limit, remaining: 0, retryAfterSec: 60 };
    }
    return { allowed: true, limit: policy.limit, remaining: policy.limit, retryAfterSec: policy.windowSeconds };
  }

  if (!normalized.length) {
    return { allowed: true, limit: policy.limit, remaining: policy.limit, retryAfterSec: policy.windowSeconds };
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const rows: Array<{ keyHash: string; startedAt: Date; count: number; limit: number }> = [];
    for (const dimension of normalized) {
      const keyHash = makeKey(policy, dimension);
      await client.query(
        `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`,
        [`api-rate:${keyHash}`]
      );
      const { rows: found } = await client.query(
        `SELECT window_started_at, request_count
           FROM api_rate_limits
          WHERE key_hash = $1
          FOR UPDATE`,
        [keyHash]
      );
      const row = found[0];
      rows.push({
        keyHash,
        startedAt: row ? new Date(row.window_started_at) : new Date(),
        count: row ? Number(row.request_count) : 0,
        limit: policy.dimensionLimits?.[dimension.type] ?? policy.limit,
      });
    }

    const now = Date.now();
    for (const row of rows) {
      if (now - row.startedAt.getTime() < policy.windowSeconds * 1000 && row.count >= row.limit) {
        const retryAfterSec = Math.max(
          1,
          Math.ceil((policy.windowSeconds * 1000 - (now - row.startedAt.getTime())) / 1000)
        );
        await client.query("ROLLBACK");
        return { allowed: false, limit: row.limit, remaining: 0, retryAfterSec };
      }
    }

    let minimumRemaining = policy.limit;
    for (const row of rows) {
      const active = now - row.startedAt.getTime() < policy.windowSeconds * 1000;
      const nextCount = active ? row.count + 1 : 1;
      minimumRemaining = Math.min(minimumRemaining, Math.max(0, row.limit - nextCount));

      await client.query(
        `INSERT INTO api_rate_limits (key_hash, window_started_at, request_count, updated_at)
         VALUES ($1, NOW(), 1, NOW())
         ON CONFLICT (key_hash) DO UPDATE SET
           window_started_at = CASE
             WHEN api_rate_limits.window_started_at <= NOW() - ($2::int * INTERVAL '1 second') THEN NOW()
             ELSE api_rate_limits.window_started_at
           END,
           request_count = CASE
             WHEN api_rate_limits.window_started_at <= NOW() - ($2::int * INTERVAL '1 second') THEN 1
             ELSE api_rate_limits.request_count + 1
           END,
           updated_at = NOW()`,
        [row.keyHash, policy.windowSeconds]
      );
    }

    await client.query("COMMIT");
    return {
      allowed: true,
      limit: policy.limit,
      remaining: minimumRemaining,
      retryAfterSec: policy.windowSeconds,
    };
  } catch {
    await client.query("ROLLBACK").catch(() => {});
    if (process.env.NODE_ENV === "production") {
      return { allowed: false, limit: policy.limit, remaining: 0, retryAfterSec: 60 };
    }
    return { allowed: true, limit: policy.limit, remaining: policy.limit, retryAfterSec: policy.windowSeconds };
  } finally {
    client.release();
  }
}
