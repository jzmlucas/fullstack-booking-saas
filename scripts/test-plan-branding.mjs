import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const types = read("lib/types.ts");
const settings = read("app/api/painel/settings/route.ts");
const logo = read("app/api/painel/branding/logo/route.ts");
const migration = read("db/migrations/001_initial_schema.sql");
const catalog = read("app/api/public/[slug]/catalog/route.ts");
const publicLogo = read("app/api/public/[slug]/branding/logo/route.ts");

assert.match(types, /PLAN_BRANDING_CAPABILITIES/);
assert.match(types, /essencial: \{ customLogo: true, customPublicName: true, themePresets: true, customSlug: true \}/);
assert.match(types, /profissional: \{ customLogo: true, customPublicName: true, themePresets: true, customSlug: true \}/);
assert.match(types, /equipe: \{ customLogo: true, customPublicName: true, themePresets: true, customSlug: true \}/);

assert.match(settings, /PLAN_FEATURE_LOCKED/);
assert.match(settings, /A personalização de cores está disponível/);
assert.match(settings, /O nome público personalizado está disponível/);
assert.match(logo, /200_000/);
assert.match(logo, /isWebp/);
assert.match(logo, /customLogo/);

assert.match(migration, /public_display_name/);
assert.match(migration, /public_logo_webp BYTEA/);
assert.match(migration, /public_logo_size_bytes/);
assert.match(migration, /200000/);

assert.match(catalog, /public_display_name/);
assert.match(catalog, /has_public_logo/);
assert.match(publicLogo, /Content-Type.*image\/webp/s);

console.log("PASS: regras de personalização por plano e armazenamento de logo");
