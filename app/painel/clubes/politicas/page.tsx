import { legacyPanelRedirect } from "@/lib/panel-server";

export default async function LegacyClubPoliticasPage() {
  await legacyPanelRedirect("/clubes/politicas");
}
