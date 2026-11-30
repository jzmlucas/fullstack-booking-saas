import { legacyPanelRedirect } from "@/lib/panel-server";

export default async function LegacyClubRelatoriosPage() {
  await legacyPanelRedirect("/clubes/relatorios");
}
