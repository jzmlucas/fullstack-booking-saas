import { redirect } from "next/navigation";
import VerifyEmailClient from "@/components/features/auth/verify-email";
import { verifyEmailToken } from "@/lib/email-verification";

type Props = {
  searchParams: Promise<{
    token?: string;
    email?: string;
  }>;
};

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function VerifyEmailPage({ searchParams }: Props) {
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token.trim() : "";
  const email = typeof params.email === "string" ? params.email : "";

  // O link é processado no servidor e, após a confirmação, o e-mail segue
  // preenchido no login para concluir o acesso ao painel.
  if (token) {
    const result = await verifyEmailToken(token);

    if (result.ok) {
      redirect(`/painel/login?email=${encodeURIComponent(result.email)}&verified=1`);
    }

    return <VerifyEmailClient email={email} error={result.error} />;
  }

  return <VerifyEmailClient email={email} />;
}
