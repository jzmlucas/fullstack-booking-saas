import type { Preview } from "@storybook/nextjs-vite";
import type { CSSProperties } from "react";
import "../app/globals.css";

const themes = {
  folhaagenda: {
    "--primary-color": "#0DB88D",
    "--primary-hover": "#087F66",
    "--primary-text": "#181A20",
    "--primary-rgb": "13, 184, 141",
  },
  oceano: {
    "--primary-color": "#1677C8",
    "--primary-hover": "#0B5A9B",
    "--primary-text": "#132238",
    "--primary-rgb": "22, 119, 200",
  },
  rose: {
    "--primary-color": "#D45D79",
    "--primary-hover": "#A63D59",
    "--primary-text": "#2B1720",
    "--primary-rgb": "212, 93, 121",
  },
} as const;

const preview: Preview = {
  tags: ["autodocs"],
  globalTypes: {
    tenantTheme: {
      description: "Tema demonstrativo do estabelecimento",
      toolbar: {
        icon: "paintbrush",
        items: [
          { value: "folhaagenda", title: "FolhaAgenda" },
          { value: "oceano", title: "Oceano" },
          { value: "rose", title: "Rose" },
        ],
      },
    },
  },
  initialGlobals: { tenantTheme: "folhaagenda" },
  decorators: [
    (Story, context) => {
      const theme = themes[context.globals.tenantTheme as keyof typeof themes] || themes.folhaagenda;
      return (
        <div style={theme as CSSProperties} className="min-h-screen bg-canvas text-ink antialiased">
          <Story />
        </div>
      );
    },
  ],
  parameters: {
    layout: "centered",
    nextjs: {
      appDirectory: true,
      navigation: {
        pathname: "/",
        query: {},
        segments: [],
      },
    },
    options: {
      storySort: {
        order: ["Fundamentos", "UI", "Formulários", "Agendamento", "Autenticação", "Feedback", "Painel", "Layout", "Marketing"],
      },
    },
    backgrounds: {
      options: {
        canvas: { name: "Canvas", value: "#FFFFFF" },
        soft: { name: "Superfície suave", value: "#F7FAF9" },
        dark: { name: "Escuro", value: "#181A20" },
      },
    },
    controls: {
      matchers: {
        color: /(background|color|foreground)$/i,
        date: /Date$/i,
      },
    },
    viewport: {
      options: {
        mobile: { name: "Celular", styles: { width: "390px", height: "844px" } },
        tablet: { name: "Tablet", styles: { width: "768px", height: "1024px" } },
        desktop: { name: "Desktop", styles: { width: "1440px", height: "900px" } },
      },
    },
  },
};

export default preview;
