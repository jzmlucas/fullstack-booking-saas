import { PaymentStatus } from "@/components/features/billing/payment-status";
import { CircleX } from "lucide-react";

export default function PaymentStatusPage() {
  return (
    <PaymentStatus icon={<CircleX className="h-7 w-7" />} title="Pagamento cancelado" description="O pagamento foi cancelado. Sua assinatura não será ativada por esta tentativa." actionLabel="Tentar novamente" />
  );
}
