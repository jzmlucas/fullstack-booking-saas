import type { MetadataRoute } from "next";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || "https://folhaagenda.com.br";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      // Páginas privadas e transitórias recebem X-Robots-Tag: noindex
      // no proxy. Mantemos o crawl permitido para que os crawlers possam
      // descobrir e processar corretamente essa diretiva.
      allow: "/",
      disallow: ["/api/"],
    },
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
