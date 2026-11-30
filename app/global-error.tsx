"use client";

import { useEffect } from "react";
import { HttpErrorPage } from "@/components/feedback/http-error-page";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("[global error]", error);
  }, [error]);

  return (
    <html lang="pt-BR">
      <body>
        <HttpErrorPage
          code="500"
          title="Tivemos um problema inesperado"
          description="O FolhaAgenda encontrou um erro inesperado. Tente novamente ou volte ao início."
          image="/images/folhaagenda-500.png"
          retry
        />
      </body>
    </html>
  );
}
