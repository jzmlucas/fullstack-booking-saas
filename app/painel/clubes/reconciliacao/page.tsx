import { legacyPanelRedirect } from "@/lib/panel-server";

export default async function LegacyClubReconciliacaoPage() {
  await legacyPanelRedirect("/clubes/reconciliacao");
}
