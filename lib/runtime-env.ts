/**
 * Ambiente lido em RUNTIME.
 *
 * `process.env.NODE_ENV` escrito literalmente é substituído pelo bundler no
 * `next build`. Como o Dockerfile faz o build com NODE_ENV=production, o
 * `NODE_ENV: development` do docker-compose local nunca tinha efeito: o código
 * "de desenvolvimento" era eliminado do bundle (limites de rate limit maiores,
 * Turnstile de teste, etc.).
 *
 * O acesso por chave dinâmica abaixo NÃO é substituído em build.
 *
 * Fail-closed: qualquer valor diferente de "development"/"test" (inclusive
 * ausente) é tratado como produção.
 */
function readRuntimeEnv(name: string): string | undefined {
  return process.env[name];
}

const runtimeNodeEnv = readRuntimeEnv("NODE_ENV");

export const IS_DEVELOPMENT_RUNTIME =
  runtimeNodeEnv === "development" || runtimeNodeEnv === "test";

export const IS_PRODUCTION_RUNTIME = !IS_DEVELOPMENT_RUNTIME;
