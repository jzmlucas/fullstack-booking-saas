import { legacyPanelRedirect } from "@/lib/panel-server";

export default async function LegacyClubMarketingPage() {
  await legacyPanelRedirect("/clubes/divulgar");
}
