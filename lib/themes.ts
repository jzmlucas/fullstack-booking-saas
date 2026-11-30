export interface ThemePreset {
  id: string;
  name: string;
  primaryColor: string;
  hoverColor: string;
  textColor: string;
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: "default-green",
    name: "Verde FolhaAgenda (Padrão)",
    primaryColor: "#71e587",
    hoverColor: "#5dd275",
    textColor: "#052e16",
  },
  {
    id: "ocean-blue",
    name: "Azul Barbearia Clássica",
    primaryColor: "#38bdf8",
    hoverColor: "#0ea5e9",
    textColor: "#082f49",
  },
  {
    id: "gold-luxury",
    name: "Dourado Gold / Premium",
    primaryColor: "#fbbf24",
    hoverColor: "#f59e0b",
    textColor: "#451a03",
  },
  {
    id: "rose-beauty",
    name: "Rosa Salão & Estética",
    primaryColor: "#f472b6",
    hoverColor: "#ec4899",
    textColor: "#500724",
  },
  {
    id: "purple-studio",
    name: "Roxo Studio & Hair",
    primaryColor: "#a855f7",
    hoverColor: "#9333ea",
    textColor: "#2e1065",
  },
  {
    id: "emerald-pro",
    name: "Verde Esmeralda",
    primaryColor: "#10b981",
    hoverColor: "#059669",
    textColor: "#022c22",
  },
];

export function hexToRgb(hex: string): string {
  let c = hex.replace("#", "");
  if (c.length === 3) {
    c = c.split("").map((x) => x + x).join("");
  }
  const num = parseInt(c, 16);
  return `${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}`;
}

export function readableTextOnColor(hex: string): "#052e16" | "#ffffff" {
  const raw = hex.replace("#", "");
  const value = raw.length === 3 ? raw.split("").map((digit) => digit + digit).join("") : raw;
  if (!/^[0-9a-fA-F]{6}$/.test(value)) return "#052e16";
  const linear = (byte: number) => {
    const channel = byte / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  };
  const channels = [0, 2, 4].map((index) => linear(parseInt(value.slice(index, index + 2), 16)));
  const luminance = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  const darkLuminance = 0.2126 * linear(5) + 0.7152 * linear(46) + 0.0722 * linear(22);
  const whiteContrast = 1.05 / (luminance + 0.05);
  const darkContrast = (luminance + 0.05) / (darkLuminance + 0.05);
  return whiteContrast >= darkContrast ? "#ffffff" : "#052e16";
}
