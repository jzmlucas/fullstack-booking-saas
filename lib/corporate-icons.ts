export const CORPORATE_ICON_FILES = [
  "avatar-01.webp", "avatar-02.webp", "avatar-03.webp", "avatar-04.webp", "avatar-05.webp",
  "avatar-06.webp", "avatar-07.webp", "avatar-08.webp", "avatar-09.webp", "avatar-10.webp",
  "avatar-11.webp", "avatar-12.webp", "avatar-13.webp", "avatar-14.webp", "avatar-15.webp",
  "avatar-16.webp", "avatar-17.webp", "avatar-18.webp", "avatar-19.webp", "avatar-20.webp",
  "estabelecimento-academia.webp", "estabelecimento-automotivo.webp", "estabelecimento-barbearia.webp",
  "estabelecimento-cilios.webp", "estabelecimento-clinica.webp", "estabelecimento-depilacao.webp",
  "estabelecimento-estetica.webp", "estabelecimento-fisioterapia.webp", "estabelecimento-gastronomia.webp",
  "estabelecimento-loja.webp", "estabelecimento-manicure.webp", "estabelecimento-massagem.webp",
  "estabelecimento-natural.webp", "estabelecimento-odontologia.webp", "estabelecimento-outros.webp",
  "estabelecimento-petshop.webp", "estabelecimento-podologia.webp", "estabelecimento-salao.webp",
  "estabelecimento-saude.webp", "estabelecimento-spa.webp", "estabelecimento-tatuagem.webp",
  "estabelecimento-veterinaria.webp", "profissional-barbeiro-cacheado.webp",
  "profissional-barbeiro-oculos.webp", "profissional-barbeiro.webp", "profissional-cabeleireiro.webp",
  "profissional-profissional-cabelo-longo.webp", "profissional-profissional-cacheado.webp",
  "profissional-profissional-coque.webp", "profissional-profissional-curto.webp",
  "profissional-profissional-loiro.webp", "profissional-profissional-ondas.webp",
  "variante-agenda.webp", "variante-amigavel.webp", "variante-comercio.webp", "variante-elegante.webp",
  "variante-inverno.webp", "variante-minimalista.webp", "variante-moderno.webp", "variante-natal.webp",
  "variante-natural.webp", "variante-outono.webp", "variante-pontualidade.webp", "variante-premium.webp",
  "variante-promocao.webp", "variante-verao.webp",
] as const;

export type CorporateIconCategory = "Estabelecimentos" | "Profissionais" | "Avatares" | "Variações";
export const CORPORATE_ICON_CATEGORIES: CorporateIconCategory[] = [
  "Estabelecimentos", "Profissionais", "Avatares", "Variações",
];

const LABELS: Record<string, string> = {
  academia: "Academia", automotivo: "Automotivo", barbearia: "Barbearia", cilios: "Cílios",
  clinica: "Clínica", depilacao: "Depilação", estetica: "Estética", fisioterapia: "Fisioterapia",
  gastronomia: "Gastronomia", loja: "Loja", manicure: "Manicure", massagem: "Massagem",
  natural: "Natural", odontologia: "Odontologia", outros: "Outros negócios", petshop: "Pet shop",
  podologia: "Podologia", salao: "Salão de beleza", saude: "Saúde", spa: "Spa", tatuagem: "Tatuagem",
  veterinaria: "Veterinária", barbeiro: "Barbeiro", "barbeiro-cacheado": "Barbeiro cacheado",
  "barbeiro-oculos": "Barbeiro com óculos", cabeleireiro: "Cabeleireiro", "cabelo-longo": "Cabelo longo",
  cacheado: "Cabelo cacheado", coque: "Cabelo preso", curto: "Cabelo curto", loiro: "Cabelo loiro",
  ondas: "Cabelo ondulado", agenda: "Agenda", amigavel: "Amigável", comercio: "Comércio",
  elegante: "Elegante", inverno: "Inverno", minimalista: "Minimalista", moderno: "Moderno",
  natal: "Natal", outono: "Outono", pontualidade: "Pontualidade", premium: "Premium",
  promocao: "Promoção", verao: "Verão",
};

export function corporateIconPath(file: string) {
  return `/icons/corporate/${file}`;
}

export function isCorporateIconPath(path: string) {
  return CORPORATE_ICON_FILES.some((file) => corporateIconPath(file) === path);
}

export function corporateIconCategory(file: string): CorporateIconCategory {
  if (file.startsWith("estabelecimento-")) return "Estabelecimentos";
  if (file.startsWith("profissional-")) return "Profissionais";
  if (file.startsWith("avatar-")) return "Avatares";
  return "Variações";
}

export function corporateIconLabel(file: string) {
  const stem = file.replace(/\.webp$/i, "");
  if (stem.startsWith("avatar-")) return `Retrato ${stem.slice("avatar-".length)}`;
  const slug = stem
    .replace(/^(estabelecimento|profissional|variante)-/, "")
    .replace(/^profissional-/, "");
  return LABELS[slug] || slug.replaceAll("-", " ").replace(/\b\p{L}/gu, (letter) => letter.toLocaleUpperCase("pt-BR"));
}
