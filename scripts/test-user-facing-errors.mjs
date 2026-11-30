import assert from "node:assert/strict";
import { z } from "zod";
import { parseJson } from "../lib/api-validation.ts";

const schema = z.object({ name: z.string().min(2), email: z.string().email("Informe um e-mail válido.") });
const request = (body, headers = { "content-type": "application/json" }) =>
  new Request("http://localhost/api/test", { method: "POST", headers, body });

const malformed = await parseJson(request("{"), schema);
assert.deepEqual(malformed, {
  ok: false,
  error: "Não foi possível ler os dados enviados. Atualize a página e tente novamente.",
});

const wrongFormat = await parseJson(request("{}", { "content-type": "text/plain" }), schema);
assert.equal(wrongFormat.ok, false);
assert.doesNotMatch(wrongFormat.error, /JSON|Content-Type|Payload/i);

const invalidType = await parseJson(request(JSON.stringify({ name: 123, email: "a@b.com" })), schema);
assert.deepEqual(invalidType, { ok: false, error: "Confira os dados informados e tente novamente." });

const custom = await parseJson(request(JSON.stringify({ name: "Ana", email: "errado" })), schema);
assert.deepEqual(custom, { ok: false, error: "Informe um e-mail válido." });

console.log("PASS: erros de formulário mantêm mensagens simples sem expor detalhes técnicos.");
