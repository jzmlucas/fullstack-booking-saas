import { legacyPanelRedirect } from "@/lib/panel-server";

export default async function LegacyClubDependentesPage() {
  await legacyPanelRedirect("/clubes/dependentes");
}
