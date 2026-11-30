import { legacyPanelRedirect } from "@/lib/panel-server";

export default async function LegacyClubIndexPage() {
  await legacyPanelRedirect("/clubes");
}
