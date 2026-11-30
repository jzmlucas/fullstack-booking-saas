import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Criar conta",
  robots: { index: false, follow: false },
};

import CadastroClient from "@/components/features/auth/registration-form";

// Renderizada a cada requisição para ler a site key do ambiente em RUNTIME.
// Variáveis NEXT_PUBLIC_* usadas em componentes client são gravadas no bundle
// durante o build; se o build não recebeu a chave (ex.: `docker compose up
// --build` sem --env-file), o widget do Turnstile simplesmente não aparecia.
export const dynamic = "force-dynamic";

export default function CadastroPage() {
  const turnstileSiteKey =
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || "";

  return <CadastroClient turnstileSiteKey={turnstileSiteKey} />;
}
