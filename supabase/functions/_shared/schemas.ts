import { z } from 'npm:zod@4'

const amount = z.number().min(0).max(10000)
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const ItemSchema = z.object({
  name: z.string().min(1).max(80),
  qty: z.number().positive().max(10000).describe('Quantity in the given unit'),
  unit: z.string().max(20).describe('g, ml, piece, katori, plate, slice, scoop, tbsp ...'),
  kcal: amount, protein_g: amount, carbs_g: amount, fat_g: amount, fibre_g: amount,
})

export const FoodEstimate = z.object({
  title: z.string().min(1).max(120).describe('Short name for the whole meal'),
  items: z.array(ItemSchema).min(1),
  assumptions: z.array(z.string()).describe('Portion or cooking assumptions made, short'),
})
export type FoodEstimate = z.infer<typeof FoodEstimate>

export const ActivityEstimate = z.object({
  kind: z.enum(['cardio', 'sport']),
  title: z.string().min(1).max(120),
  duration_min: z.number().positive().max(1440).nullable(),
  distance_km: z.number().positive().max(500).nullable(),
  kcal_burned: z.number().min(0).max(10000).nullable(),
})
export type ActivityEstimate = z.infer<typeof ActivityEstimate>

export const ReviewText = z.object({ text: z.string().min(1) })

export const ProposeFood = z.object({ title: z.string().min(1).max(120), logical_date: date, items: z.array(ItemSchema).min(1) })
export const ProposeActivity = ActivityEstimate.extend({ logical_date: date })
export const ProposeWater = z.object({ ml: z.number().int().min(1).max(5000), logical_date: date })
export const ProposeWeighIn = z.object({ weight_kg: z.number().min(25).max(300), logical_date: date })

export type Proposal =
  | { type: 'food'; data: z.infer<typeof ProposeFood> }
  | { type: 'activity'; data: z.infer<typeof ProposeActivity> }
  | { type: 'water'; data: z.infer<typeof ProposeWater> }
  | { type: 'weigh_in'; data: z.infer<typeof ProposeWeighIn> }
