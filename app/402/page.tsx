import { HttpErrorPage } from "@/components/feedback/http-error-page";
export default function PaymentRequiredPage() {
  return <HttpErrorPage code="402" title="Esta agenda está indisponível" description="O estabelecimento precisa regularizar o plano antes de aceitar novos agendamentos. Seus dados e horários continuam protegidos." image="/images/folhaagenda-402.png" />;
}
