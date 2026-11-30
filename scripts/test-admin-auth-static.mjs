import assert from "node:assert/strict";
import fs from "node:fs";

const auth = fs.readFileSync("lib/admin-auth.ts", "utf8");
const route = fs.readFileSync("app/api/admin/auth/route.ts", "utf8");
const search = fs.readFileSync("app/api/admin/establishments/route.ts", "utf8");
const page = fs.readFileSync("app/admin/page.tsx", "utf8");
const envExample = fs.readFileSync(".env.example", "utf8");

assert.match(auth, /FOLHAAGENDA_ADMIN_PASSWORD/);
assert.match(auth, /createHmac\("sha256"/);
assert.match(auth, /timingSafeEqual/);
assert.match(auth, /httpOnly: true/);
assert.match(auth, /sameSite: "strict"/);
assert.match(auth, /consumeAuthRateLimit/);
assert.match(route, /Acesso administrativo não configurado/);
assert.match(search, /isAdminAuthenticated\(request\)/);
assert.match(search, /LIMIT \$2 OFFSET \$3/);
assert.doesNotMatch(search, /customer|email|asaas|token|credential/i);
assert.match(page, /Estabelecimentos/);
assert.match(page, /\/api\/admin\/establishments/);
assert.match(envExample, /FOLHAAGENDA_ADMIN_PASSWORD=""/);

console.log("PASS: autenticação admin isolada, sessão assinada e busca administrativa somente leitura");
