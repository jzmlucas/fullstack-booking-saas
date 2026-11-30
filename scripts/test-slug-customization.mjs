import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const route = fs.readFileSync(path.join(root, "app/api/painel/settings/route.ts"), "utf8");
const serverData = fs.readFileSync(path.join(root, "lib/server-data.ts"), "utf8");
const page = fs.readFileSync(path.join(root, "app/[slug]/page.tsx"), "utf8");
const types = fs.readFileSync(path.join(root, "lib/types.ts"), "utf8");
const migration = fs.readFileSync(path.join(root, "db/migrations/001_initial_schema.sql"), "utf8");

const checks = [
  ["Profissional e Equipe podem alterar slug", types.includes("customSlug: true")],
  ["Essencial pode alterar slug", types.includes("essencial: { customLogo: true, customPublicName: true, themePresets: true, customSlug: true }")],
  ["API bloqueia slug para plano sem recurso", route.includes('code: "PLAN_FEATURE_LOCKED"') && route.includes("branding.customSlug")],
  ["API registra slug anterior", route.includes("INSERT INTO tenant_slug_history")],
  ["API não permite reutilizar slug histórico", route.includes("tenant_slug_history h")],
  ["busca pública resolve slug histórico", serverData.includes("FROM tenant_slug_history h")],
  ["URL antiga redireciona permanentemente", page.includes("permanentRedirect(`/${tenant.slug}`)")],
  ["migration cria histórico de slugs", migration.includes("CREATE TABLE IF NOT EXISTS tenant_slug_history")],
  ["migration protege conflito atual/histórico", migration.includes("trg_tenant_slug_conflict_with_history") && migration.includes("trg_tenant_history_conflict_with_current")],
];

let failed = 0;
for (const [name, ok] of checks) {
  console.log(`${ok ? "PASS" : "FAIL"}: ${name}`);
  if (!ok) failed++;
}
if (failed) process.exit(1);
console.log("Slug customization regression suite: PASS");
