import { HttpErrorPage } from "@/components/feedback/http-error-page";
export default function ServerErrorPage() {
  return <HttpErrorPage code="500" title="Tivemos um problema inesperado" description="Não foi possível concluir esta operação agora. Tente novamente em instantes; se o problema continuar, nossa equipe deve investigar o erro." image="/images/folhaagenda-500.png" retry />;
}
