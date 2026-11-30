import { PaymentStatus } from "@/components/features/billing/payment-status";
import { CheckCircle2 } from "lucide-react";

export default function PaymentStatusPage() {
  return (
    <PaymentStatus icon={<CheckCircle2 className="h-7 w-7" />} title="Pagamento iniciado" description="Recebemos sua solicitação. A assinatura será liberada após a confirmação do pagamento pelo Asaas. Você pode acompanhar a situação em Plano e cobrança." actionLabel="Voltar para plano e cobrança" />
  );
}
