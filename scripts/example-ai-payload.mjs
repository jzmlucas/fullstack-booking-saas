import { summarizeBookings } from "../lib/ai-analysis.ts";
import { buildIntelligencePayload } from "../lib/business-intelligence.ts";

const period = { start: "2026-10-01", end: "2026-10-30", timezone: "America/Sao_Paulo" };
const bookings = [
  { status: "completed", price_cents: 5000, duration_minutes: 30, service_id: "synthetic-1", service_name: "Serviço fictício", professional_id: "synthetic-p1", professional_name: "Pessoa fictícia", local_hour: 10, local_weekday: 4 },
  { status: "no_show", price_cents: 5000, duration_minutes: 30, service_id: "synthetic-1", service_name: "Serviço fictício", professional_id: "synthetic-p1", professional_name: "Pessoa fictícia", local_hour: 11, local_weekday: 4 },
  { status: "cancelled", price_cents: 5000, duration_minutes: 30, service_id: "synthetic-1", service_name: "Serviço fictício", professional_id: "synthetic-p1", professional_name: "Pessoa fictícia", local_hour: 12, local_weekday: 4 },
];
console.log(JSON.stringify(buildIntelligencePayload(summarizeBookings(bookings, period)), null, 2));
