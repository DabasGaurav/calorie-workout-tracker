// Compares the configured AI model with my own meal figures: npm run eval:food
// Reads the same variables as the server, from the shell or from supabase/.env.
import { aiConfig } from '../supabase/functions/_shared/ai.ts'
import { parseFood, type Ctx } from '../supabase/functions/_shared/features.ts'
import { sumItems, type Item } from '../supabase/functions/_shared/logic.ts'

const file: Record<string, string> = {}
try {
  for (const l of Deno.readTextFileSync('supabase/.env').split('\n')) { const m = l.match(/^([A-Z_]+)=(.*)$/); if (m) file[m[1]] = m[2].trim() }
} catch { /* shell variables only */ }
const ai = aiConfig((k) => Deno.env.get(k) || file[k])

// The rows in seed.ts are plain JSON arrays.
const src = Deno.readTextFileSync('src/seed.ts')
const meals = JSON.parse(src.slice(src.indexOf('= [\n') + 2, src.indexOf('\n]\n') + 2).replace(/,(\s*\])/g, '$1')) as [string, string[], [string, number, string, number, number, number, number, number][]][]

let tokens = { input: 0, output: 0 }
const ctx: Ctx = { ai, today: '2026-01-01', rpc: () => { throw new Error('not used') }, log: async (_f, _m, u) => { tokens.input += u.input; tokens.output += u.output } }
const pct = (a: number, b: number) => `${a >= b ? '+' : ''}${Math.round(((a - b) / b) * 100)}%`
const errors: number[] = []
console.log(`${ai.provider.name} / ${ai.fast}\n`)
for (const [name, cats, rows] of meals) {
  if (cats.includes('add-on')) continue
  const mine = sumItems(rows.map(([n, qty, unit, kcal, protein_g, carbs_g, fat_g, fibre_g]): Item => ({ name: n, qty, unit, kcal, protein_g, carbs_g, fat_g, fibre_g })))
  const start = Date.now(); tokens = { input: 0, output: 0 }
  try {
    const got = sumItems((await parseFood(ctx, rows.map((r) => `${r[1]} ${r[2]} ${r[0]}`).join(', '), 60)).items)
    errors.push(Math.abs(got.kcal - mine.kcal) / mine.kcal)
    console.log(`${name.padEnd(30)} kcal ${got.kcal} vs ${mine.kcal} (${pct(got.kcal, mine.kcal)})  protein ${got.protein_g} vs ${mine.protein_g} (${pct(got.protein_g, mine.protein_g)})  ${((Date.now() - start) / 1000).toFixed(1)}s  ${tokens.input}+${tokens.output} tokens`)
  } catch (e) { console.log(`${name.padEnd(30)} failed: ${(e as Error).message}`) }
}
if (errors.length) console.log(`\nAverage calorie difference: ${Math.round((errors.reduce((a, b) => a + b, 0) / errors.length) * 100)}%. My figures are estimates too, so this shows agreement, not truth.`)
