import { legacyPanelRedirect } from "@/lib/panel-server";

export default async function LegacyClubLeitorPage() {
  await legacyPanelRedirect("/clubes/leitor");
}
