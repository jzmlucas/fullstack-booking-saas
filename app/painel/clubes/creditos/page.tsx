import { legacyPanelRedirect } from "@/lib/panel-server";

export default async function LegacyClubCreditosPage() {
  await legacyPanelRedirect("/clubes/creditos");
}
