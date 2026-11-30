import { legacyPanelRedirect } from "@/lib/panel-server";

export default async function LegacyClubContratarPage() {
  await legacyPanelRedirect("/clubes/contratar");
}
