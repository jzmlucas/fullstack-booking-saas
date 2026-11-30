import { legacyPanelRedirect } from "@/lib/panel-server";

export default async function LegacyHelpPage() {
  await legacyPanelRedirect("/ajuda");
}
