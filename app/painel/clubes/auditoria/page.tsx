import { legacyPanelRedirect } from "@/lib/panel-server";

export default async function LegacyClubAuditoriaPage() {
  await legacyPanelRedirect("/clubes/auditoria");
}
