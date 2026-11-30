import { legacyPanelRedirect } from "@/lib/panel-server";

export default async function LegacyClubAssinantesPage() {
  await legacyPanelRedirect("/clubes/assinantes");
}
