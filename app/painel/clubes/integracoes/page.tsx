import { legacyPanelRedirect } from "@/lib/panel-server";

export default async function LegacyClubIntegracoesPage() {
  await legacyPanelRedirect("/clubes/integracoes");
}
