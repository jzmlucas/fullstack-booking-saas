import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Comfortaa", "Trebuchet MS", "sans-serif"],
        },
      colors: {
        // Compatibility scale derived from the official FolhaAgenda tokens.
        emerald: {
          50: "#E8F8F3",
          100: "#E8F8F3",
          200: "#C6EFE4",
          300: "#77D9BD",
          400: "#35C7A2",
          500: "var(--brand)",
          600: "var(--brand-dark)",
          700: "#06644F",
          800: "#054B3C",
          900: "#033A30",
          950: "#022A22",
        },
        background: "var(--background)",
        foreground: "var(--foreground)",
        brand: {
          DEFAULT: "var(--brand)",
          dark: "var(--brand-dark)",
          ink: "var(--brand-ink)",
          mint: "var(--brand-mint)",
          soft: "var(--brand-soft)",
        },
        canvas: "var(--canvas)",
        "panel-ground": "var(--panel-ground)",
        ink: "var(--ink)",
        muted: "var(--muted)",
        disabled: "var(--disabled)",
        line: "var(--line)",
        success: {
          DEFAULT: "var(--success)",
          dark: "var(--success-dark)",
          soft: "var(--success-soft)",
        },
        warning: {
          DEFAULT: "var(--warning)",
          dark: "var(--warning-dark)",
          soft: "var(--warning-soft)",
        },
        danger: "var(--danger)",
        info: "var(--info)",
        primary: {
          DEFAULT: "var(--primary-color)",
          50: "#E8F8F3",
          100: "#E8F8F3",
          200: "#C6EFE4",
          300: "#77D9BD",
          400: "var(--brand)",
          500: "var(--primary-color)",
          600: "var(--primary-hover)",
          700: "var(--brand-dark)",
          800: "#054B3C",
          900: "#033A30",
          950: "#022A22",
        },
      },
      boxShadow: {
        brand: "var(--shadow-brand)",
        "brand-lg": "var(--shadow-brand-lg)",
      },
      borderRadius: {
        "2xl": "1rem",
        "3xl": "1.5rem",
      },
    },
  },
  plugins: [],
};
export default config;
