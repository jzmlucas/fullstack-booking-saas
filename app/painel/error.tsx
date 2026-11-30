"use client";

import { useEffect } from "react";

export default function PainelError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[painel] erro de renderização:", error);
  }, [error]);

  return (
    <div className="rounded-3xl border border-red-200 bg-red-50 p-8 text-center">
      <h2 className="text-lg font-bold text-ink">Não foi possível carregar esta tela</h2>
      <p className="mx-auto mt-2 max-w-xl text-sm text-danger">
        Ocorreu um erro ao renderizar o painel. Seus dados não foram apagados.
      </p>
      <button
        type="button"
        onClick={() => reset()}
        className="mt-5 rounded-xl bg-brand px-4 py-2.5 text-sm font-bold text-ink"
      >
        Tentar novamente
      </button>
    </div>
  );
}
