export type PromotionPlan = 'essencial' | 'profissional' | 'equipe';
export const promotionLimit = (_plan: string): number | null => null;
export const promotionFeatures = (_plan: string) => ({ colors: true, advanced: true });
export const promotionColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
export const promotionStyle = (value: unknown): value is string => typeof value === 'string' && ['square','rounded','dots'].includes(value);
