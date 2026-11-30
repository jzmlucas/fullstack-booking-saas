export async function readAnalysisResponse<T>(response: Response, fallback: string): Promise<T> {
  if (!response.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    if (response.status === 401 || response.status === 403 || response.redirected) {
      throw new Error("Sua sessão expirou. Entre novamente e tente de novo.");
    }
    throw new Error(response.status >= 500
      ? "O servidor interrompeu a análise. Sua franquia não será consumida se a geração falhou. Tente novamente mais tarde."
      : fallback);
  }
  let body: T & { error?: string };
  try {
    body = await response.json() as T & { error?: string };
  } catch {
    throw new Error("O servidor retornou uma resposta inválida. Tente novamente mais tarde.");
  }
  if (!response.ok) throw new Error(body?.error || fallback);
  return body;
}
