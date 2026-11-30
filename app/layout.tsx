import { CookiePolicyPreview } from "@/components/features/consent/cookie-policy-preview";
import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "./globals.css";
import "./landing-animations.css";

const siteName = "FolhaAgenda";
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || "https://folhaagenda.com.br";
const description =
  "FolhaAgenda: agenda online para organizar atendimentos, equipe e clientes, com recursos de lembretes, clubes de assinatura e reengajamento.";
const socialImage = "/images/folhaagenda-social-og.png";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: `${siteName} | Agendamento online para o seu negócio`,
    template: `%s | ${siteName}`,
  },
  description,
  applicationName: siteName,
  openGraph: {
    type: "website",
    locale: "pt_BR",
    siteName,
    title: `${siteName} | Agendamento online para o seu negócio`,
    description,
    url: "/",
    images: [
      {
        url: socialImage,
        width: 1200,
        height: 630,
        alt: "FolhaAgenda — plataforma de agendamento online",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: `${siteName} | Agendamento online para o seu negócio`,
    description,
    images: [socialImage],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  icons: {
    icon: [
      { url: "/favicons/favicon.svg", type: "image/svg+xml" },
      { url: "/favicons/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicons/favicon-16x16.png", sizes: "16x16", type: "image/png" },
    ],
    apple: "/favicons/apple-touch-icon.png",
  },
  manifest: "/site.webmanifest",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  themeColor: "#0DB88D",
  colorScheme: "light",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Ler os headers torna o render dinâmico. Isso é obrigatório para o Next.js
  // aplicar o nonce da CSP (definido em proxy.ts) aos scripts de hidratação;
  // páginas estáticas não têm nonce por requisição e seriam bloqueadas.
  await headers();

  return (
    <html lang="pt-BR">
      <body className="min-h-screen bg-canvas text-ink flex flex-col antialiased font-sans overflow-x-hidden">
        {children}
        <CookiePolicyPreview />
      </body>
    </html>
  );
}
