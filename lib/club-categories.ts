export const CLUB_CATEGORIES = ["barbearia", "manicure", "cabeleireiro", "estetica", "clinica", "spa", "outros"] as const;
export type ClubCategory = typeof CLUB_CATEGORIES[number];
export const CLUB_CATEGORY_LABELS: Record<ClubCategory, string> = { barbearia: "Barbearia", manicure: "Manicure e unhas", cabeleireiro: "Cabeleireiro", estetica: "Estética", clinica: "Clínica", spa: "Spa e bem-estar", outros: "Outros" };
