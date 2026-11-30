"use client";

import { useEffect } from "react";
import { HttpErrorPage } from "@/components/feedback/http-error-page";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("[app error]", error);
  }, [error]);

  return (
    <HttpErrorPage
      code="500"
      title="Tivemos um problema inesperado"
      description="Não foi possível concluir esta operação agora. Tente novamente em instantes."
      image="/images/folhaagenda-500.png"
      retry
    />
  );
}
