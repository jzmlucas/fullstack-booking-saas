import PanelHelp from "@/components/features/panel/help";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Ajuda do painel | FolhaAgenda",
  robots: { index: false, follow: false },
};

export default function HelpPage() {
  return <PanelHelp />;
}
