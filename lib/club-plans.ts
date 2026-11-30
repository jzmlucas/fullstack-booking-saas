import { z } from "zod";
import { CLUB_CATEGORIES } from "@/lib/club-categories";
export const ClubPlanSchema = z.object({
 category:z.enum(CLUB_CATEGORIES).default("outros"),
 name:z.string().trim().min(3).max(160),slug:z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(100),
 description:z.string().max(3000).nullable().optional(),price_cents:z.number().int().min(500).max(100000000),
 cycle_months:z.union([z.literal(1),z.literal(3),z.literal(6),z.literal(12)]),
 max_members:z.number().int().positive().nullable().optional(),
 branding:z.object({primaryColor:z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),headline:z.string().max(150).optional(),imageUrl:z.string().url().max(2048).optional()}).strict().default({}),
 policies:z.object({rollover:z.boolean().optional(),rolloverMonths:z.number().int().min(0).max(24).optional(),cancellationHours:z.number().int().min(0).max(720).optional(),graceDays:z.number().int().min(0).max(30).optional(),allowDependents:z.boolean().optional(),maxDependents:z.number().int().min(0).max(20).optional(),share_benefits_with_dependents:z.boolean().optional()}).strict().default({})
}).strict();
export const ClubPlanUpdateSchema=ClubPlanSchema.partial().extend({status:z.enum(['draft','published','archived']).optional()});
export function clubLimit(plan:string){return plan==='equipe'?20:plan==='profissional'?5:plan==='essencial'?1:0;}
