import assert from "node:assert/strict";
import fs from "node:fs";

const read = (path) => fs.readFileSync(path, "utf8");
const migration = read("db/migrations/001_initial_schema.sql");
const coverUpload = read("app/api/painel/branding/cover/route.ts");
const serviceUpload = read("app/api/painel/services/[id]/image/route.ts");
const publicServiceImage = read("app/api/public/[slug]/services/[id]/image/route.ts");
const catalog = read("app/api/public/[slug]/catalog/route.ts");
const page = read("components/features/booking/public-booking/PublicBookingClient.tsx");
const servicesPage = read("app/painel/[tenantSlug]/servicos/page.tsx");
const settingsPage = read("app/painel/[tenantSlug]/configuracoes/page.tsx");

assert.match(migration, /public_cover_webp BYTEA/);
assert.match(migration, /public_cover_size_bytes <= 500000/);
assert.match(migration, /services[\s\S]*image_webp BYTEA/);
assert.match(migration, /image_size_bytes <= 200000/);
assert.match(coverUpload, /requireAuth\(request, \["owner"\]\)/);
assert.match(coverUpload, /MAX_BYTES = 500_000/);
assert.match(serviceUpload, /requireAuth\(request, \["owner", "reception"\]\)/);
assert.match(serviceUpload, /WHERE tenant_id=\$1 AND id=\$2/);
assert.match(publicServiceImage, /WHERE tenant_id=\$1 AND id=\$2 AND is_active=true/);
assert.match(catalog, /has_public_cover/);
assert.match(catalog, /image_url/);
assert.match(page, /tenant\?\.cover_url/);
assert.match(page, /Seu agendamento/);
assert.match(page, /grid-cols-4/);
assert.match(page, /safe-area-inset-bottom/);
assert.match(servicesPage, /Foto do serviço/);
assert.match(settingsPage, /Capa da página pública/);

console.log("PASS: mídia da página pública, limites e isolamento tenant");
