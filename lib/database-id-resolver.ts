import { pool, db } from "./db";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

/**
 * Compatibilidade com os IDs da loja demo em memória (srv-1, prof-1, ...).
 * O PostgreSQL usa UUIDs. Em produção, os UUIDs são retornados diretamente;
 * os aliases antigos são resolvidos pelo tenant + registro correspondente.
 */
export async function resolveServiceId(tenantId: string, serviceId: string): Promise<string | null> {
  if (isUuid(serviceId)) return serviceId;
  if (!pool) return serviceId;

  const memoryService = db.services.find((s) => s.id === serviceId && s.tenant_id === tenantId);
  if (!memoryService) return null;

  const { rows } = await pool.query(
    `SELECT id FROM services WHERE tenant_id = $1 AND name = $2 AND is_active = true LIMIT 1`,
    [tenantId, memoryService.name]
  );
  return rows[0]?.id ?? null;
}

export async function resolveProfessionalId(tenantId: string, professionalId: string): Promise<string | null> {
  if (professionalId === "any" || isUuid(professionalId)) return professionalId;
  if (!pool) return professionalId;

  const memoryProfessional = db.professionals.find(
    (p) => p.id === professionalId && p.tenant_id === tenantId
  );
  if (!memoryProfessional) return null;

  const { rows } = await pool.query(
    `SELECT id FROM professionals WHERE tenant_id = $1 AND name = $2 AND is_active = true LIMIT 1`,
    [tenantId, memoryProfessional.name]
  );
  return rows[0]?.id ?? null;
}
