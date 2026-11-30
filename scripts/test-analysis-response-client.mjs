import assert from "node:assert/strict";
import { readAnalysisResponse } from "../lib/analysis-response-client.ts";

await assert.rejects(readAnalysisResponse(new Response("<!DOCTYPE html>", { status: 504, headers: { "content-type": "text/html" } }), "Falha"), /servidor interrompeu/);
await assert.rejects(readAnalysisResponse(new Response("<!DOCTYPE html>", { status: 401, headers: { "content-type": "text/html" } }), "Falha"), /sessão expirou/);
await assert.rejects(readAnalysisResponse(new Response("{", { status: 200, headers: { "content-type": "application/json" } }), "Falha"), /resposta inválida/);
await assert.rejects(readAnalysisResponse(Response.json({ error: "Limite atingido" }, { status: 429 }), "Falha"), /Limite atingido/);
assert.deepEqual(await readAnalysisResponse(Response.json({ id: "relatorio" }), "Falha"), { id: "relatorio" });
console.log("AI analysis HTML, malformed JSON, API errors and success: PASS");
