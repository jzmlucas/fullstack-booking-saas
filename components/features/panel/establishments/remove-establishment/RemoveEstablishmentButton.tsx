"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";

export function RemoveEstablishmentButton({ tenantId, name }: { tenantId: string; name: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function remove() {
    const confirmed = window.confirm(
      `Remover “${name}” permanentemente? A remoção apagará todo o histórico e os dados deste estabelecimento, incluindo clubes, agendamentos, clientes e registros. Esta ação não pode ser desfeita. Assinaturas, pagamentos ou outras obrigações pendentes precisam ser resolvidos antes.`,
    );
    if (!confirmed) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/conta/estabelecimentos", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenantId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível remover o estabelecimento.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível remover o estabelecimento.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sm:w-auto">
      <button type="button" onClick={remove} disabled={busy} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-red-200 px-4 py-3 text-sm font-semibold text-red-800 transition hover:border-red-300 hover:bg-red-50 disabled:cursor-wait disabled:opacity-60 sm:w-auto">
        <Trash2 className="h-4 w-4" /> {busy ? "Removendo…" : "Remover"}
      </button>
      {error && <p role="alert" className="mt-2 text-sm text-red-800">{error}</p>}
    </div>
  );
}
