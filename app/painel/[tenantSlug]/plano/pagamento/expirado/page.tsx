import { PaymentStatus } from "@/components/features/billing/payment-status";
import { Clock3 } from "lucide-react";

export default function PaymentStatusPage() {
  return (
    <PaymentStatus icon={<Clock3 className="h-7 w-7" />} title="Pagamento expirado" description="O prazo para concluir este pagamento terminou. Inicie um novo pagamento em Plano e cobrança." actionLabel="Gerar novo pagamento" />
  );
}
