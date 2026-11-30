import { Pool } from "pg";
import { 
  Tenant, 
  TenantMember, 
  Professional, 
  Service, 
  ProfessionalService, 
  AvailabilityRule, 
  TimeOff, 
  Customer, 
  Appointment, 
  NotificationLog,
  TenantBusinessHour
} from "./types";

// Real PostgreSQL Pool Connection
let pool: Pool | null = null;
if (process.env.DATABASE_URL) {
  pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: Math.max(2, Number(process.env.DATABASE_POOL_MAX || 10)),
    idleTimeoutMillis: Number(process.env.DATABASE_POOL_IDLE_TIMEOUT_MS || 10000),
    // Allow brief database load/restarts to settle without prematurely killing
    // a connection attempt. This also bounds how long callers wait for a pool slot.
    connectionTimeoutMillis: Math.max(1000, Number(process.env.DATABASE_CONNECTION_TIMEOUT_MS || 10000)),
    keepAlive: true,
    keepAliveInitialDelayMillis: 10000,
    // Recycle long-lived connections so proxies/network devices do not leave
    // stale sockets in the pool indefinitely.
    maxLifetimeSeconds: 300,
    statement_timeout: 15000,
    query_timeout: 18000,
  });

  pool.on("error", (error) => {
    console.error("[postgres-pool] idle connection failed; it was discarded", error);
  });
}

export { pool };

// In-Memory Database Store (with Seed Data for immediate full demo/testing)
class InMemoryStore {
  tenants: Tenant[] = [];
  tenantBusinessHours: TenantBusinessHour[] = [];
  tenantSlugHistory: Array<{ id: string; tenant_id: string; slug: string; created_at: string }> = [];
  tenantSettings: Array<Record<string, any>> = [];
  members: (TenantMember & { password_hash: string })[] = [];
  professionals: Professional[] = [];
  services: Service[] = [];
  professionalServices: ProfessionalService[] = [];
  availabilityRules: AvailabilityRule[] = [];
  timeOffs: TimeOff[] = [];
  customers: Customer[] = [];
  appointments: Appointment[] = [];
  notifications: NotificationLog[] = [];
  panelNotifications: Array<{ id: string; tenant_id: string; appointment_id: string; created_at: string; read_at?: string | null }> = [];
  billingEvents: Array<{ id: string; tenant_id?: string; event_type: string; payload: any; processed_at: string }> = [];

  constructor() {
    this.seed();
  }

  seed() {
    // Sem tenant fixo. Demo efêmera: POST /api/painel/demo/start (PostgreSQL).
    // Memória fica vazia até haver dados de testes unitários.
  }
}

const globalStore = (global as any).__folhaAgendaStore || new InMemoryStore();
if (process.env.NODE_ENV !== "production") {
  (global as any).__folhaAgendaStore = globalStore;
}

export const db = globalStore as InMemoryStore;
