// Pure calculations, shared by the app and the server. No imports, no I/O.
// Every number the user sees comes from here or from SQL, never from the AI.

export type Nutrition = { kcal: number; protein_g: number; carbs_g: number; fat_g: number; fibre_g: number }
export type Item = Nutrition & { name: string; qty: number; unit: string }
export type PhaseType = 'cut' | 'build' | 'maintain' | 'custom'
export type Phase = {
  id?: string; name: string; type: PhaseType; start_date: string; end_date: string | null; series_start: string
  kcal: number; protein_g: number; carbs_g: number; fat_g: number; fibre_g: number; water_ml: number
}
export type DayTotal = Nutrition & { date: string; entries: number }
export type WeighIn = { id?: string; date: string; weight_kg: number; waist_cm: number | null }
export type SetRow = { exercise_id: string; name: string; date: string; workout_id: string; weight_kg: number; reps: number }
export type WorkoutRow = {
  id: string; logical_date: string; kind: 'gym' | 'cardio' | 'sport'; title: string
  duration_min: number | null; distance_km: number | null; kcal_burned: number | null
}

export const NUTRIENTS = ['kcal', 'protein_g', 'carbs_g', 'fat_g', 'fibre_g'] as const

// ---------------------------------------------------------------- dates

const DAY = 86_400_000
const toMs = (d: string) => Date.parse(d + 'T00:00:00Z')
const toStr = (ms: number) => new Date(ms).toISOString().slice(0, 10)

export const addDays = (d: string, n: number) => toStr(toMs(d) + n * DAY)
export const daysBetween = (a: string, b: string) => Math.round((toMs(b) - toMs(a)) / DAY)
/** Monday of the week that contains d. */
export const weekStart = (d: string) => addDays(d, -((new Date(toMs(d)).getUTCDay() + 6) % 7))

/** The day an instant counts towards: local time minus the cutoff hours, as a date. */
export function logicalDate(now: Date, timezone: string, cutoffHour: number): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit',
    }).formatToParts(now).map((x) => [x.type, x.value]),
  )
  const date = `${p.year}-${p.month}-${p.day}`
  return Number(p.hour) < cutoffHour ? addDays(date, -1) : date
}

export function localHour(now: Date, timezone: string): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hourCycle: 'h23', hour: '2-digit' }).format(now))
}

/** Starter meals are suggested by the time of day. */
export function mealSlot(hour: number): string {
  if (hour >= 5 && hour < 11) return 'breakfast'
  if (hour >= 11 && hour < 16) return 'lunch'
  if (hour >= 16 && hour < 20) return 'snack'
  if (hour >= 20 && hour < 23) return 'dinner'
  return 'bedtime'
}

// ---------------------------------------------------------------- nutrition

const r1 = (n: number) => Math.round(n * 10) / 10

export function sumItems(items: Nutrition[]): Nutrition {
  const t = { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fibre_g: 0 }
  for (const i of items) for (const k of NUTRIENTS) t[k] += Number(i[k]) || 0
  for (const k of NUTRIENTS) t[k] = r1(t[k])
  return t
}

/** Nutrition values belong to the whole line, so a new quantity scales them all. Always scale from the original line. */
export function scaleItem(item: Item, qty: number): Item {
  if (!(item.qty > 0) || !(qty > 0)) return item
  const f = qty / item.qty
  const out = { ...item, qty }
  for (const k of NUTRIENTS) out[k] = r1(item[k] * f)
  return out
}

/** True when calories roughly match the macros. Small items are allowed to be off. */
export function isPlausible(i: Nutrition): boolean {
  if (NUTRIENTS.some((k) => !Number.isFinite(i[k]) || i[k] < 0)) return false
  if (i.kcal <= 50) return true
  return Math.abs(4 * i.protein_g + 4 * i.carbs_g + 9 * i.fat_g - i.kcal) <= 0.2 * i.kcal
}

export function phaseFor(phases: Phase[], date: string): Phase | null {
  const sorted = [...phases].sort((a, b) => a.start_date.localeCompare(b.start_date))
  return sorted.filter((p) => p.start_date <= date).pop() ?? sorted[0] ?? null
}

/** A half-logged day would drag averages down, so only days at 60% of target or more count. */
export const isComplete = (day: DayTotal, phases: Phase[]) => {
  const p = phaseFor(phases, day.date)
  return day.entries > 0 && !!p && day.kcal >= 0.6 * p.kcal
}

export function averages(days: DayTotal[], phases: Phase[]) {
  const complete = days.filter((d) => isComplete(d, phases))
  const n = complete.length
  const mean = (f: (d: DayTotal) => number) => (n ? Math.round(complete.reduce((s, d) => s + f(d), 0) / n) : 0)
  const target = (k: (typeof NUTRIENTS)[number]) => mean((d) => phaseFor(phases, d.date)![k])
  return {
    completeDays: n,
    loggedDays: days.filter((d) => d.entries > 0).length,
    avg: Object.fromEntries(NUTRIENTS.map((k) => [k, mean((d) => d[k])])) as Nutrition,
    target: Object.fromEntries(NUTRIENTS.map((k) => [k, target(k)])) as Nutrition,
    proteinHit: complete.filter((d) => d.protein_g >= 0.95 * phaseFor(phases, d.date)!.protein_g).length,
    kcalNear: complete.filter((d) => Math.abs(d.kcal - phaseFor(phases, d.date)!.kcal) <= 0.1 * phaseFor(phases, d.date)!.kcal).length,
  }
}

// ---------------------------------------------------------------- phases

export function suggestTargets(
  type: PhaseType,
  b: { weight_kg: number; height_cm: number; age: number; sex: 'male' | 'female'; activity: number },
) {
  const bmr = 10 * b.weight_kg + 6.25 * b.height_cm - 5 * b.age + (b.sex === 'male' ? 5 : -161)
  const factor = type === 'cut' ? 0.85 : type === 'build' ? 1.08 : 1
  const kcal = Math.round(Math.max(bmr, bmr * b.activity * factor) / 25) * 25
  const protein_g = Math.round(b.weight_kg * (type === 'cut' ? 2.2 : 2))
  const fat_g = Math.round((kcal * 0.27) / 9)
  return {
    kcal, protein_g, fat_g,
    carbs_g: Math.max(0, Math.round((kcal - protein_g * 4 - fat_g * 9) / 4)),
    fibre_g: Math.round((kcal / 1000) * 14),
    water_ml: Math.round((b.weight_kg * 35) / 100) * 100,
    bmr: Math.round(bmr),
  }
}

export const ageOn = (birth: string, date: string) => Math.floor(daysBetween(birth, date) / 365.25)

// ---------------------------------------------------------------- weight

const BAND: Record<PhaseType, [number, number] | null> = {
  cut: [-0.75, -0.25], build: [0.1, 0.35], maintain: [-0.2, 0.2], custom: null,
}

export type WeightTrend =
  | { enough: false; count: number }
  | { enough: true; change_kg: number; weeks: number; pct_per_week: number; status: 'on_track' | 'too_low' | 'too_high' | 'none' }

/** Last 3 weigh-ins against the 3 before them, because weigh-ins are only once or twice a week. */
export function weightTrend(rows: WeighIn[], type: PhaseType): WeightTrend {
  const s = [...rows].sort((a, b) => a.date.localeCompare(b.date)).slice(-6)
  if (s.length < 6) return { enough: false, count: s.length }
  const mean = (x: WeighIn[], f: (w: WeighIn) => number) => x.reduce((t, w) => t + f(w), 0) / x.length
  const a = s.slice(0, 3), b = s.slice(3)
  const kgA = mean(a, (w) => w.weight_kg), kgB = mean(b, (w) => w.weight_kg)
  const weeks = (mean(b, (w) => toMs(w.date)) - mean(a, (w) => toMs(w.date))) / (7 * DAY)
  const pct = ((kgB - kgA) / kgA) * 100 / weeks
  const band = BAND[type]
  return {
    enough: true, change_kg: r1(kgB - kgA), weeks: Math.max(1, Math.round(weeks)), pct_per_week: Math.round(pct * 100) / 100,
    status: !band ? 'none' : pct < band[0] ? 'too_low' : pct > band[1] ? 'too_high' : 'on_track',
  }
}

export function weightSentence(t: WeightTrend, type: PhaseType): string {
  if (!t.enough) return `Not enough data yet. ${6 - t.count} more weigh-in${6 - t.count === 1 ? '' : 's'} needed for a trend.`
  const move = Math.abs(t.change_kg) < 0.1 ? 'Flat' : `${t.change_kg < 0 ? 'Down' : 'Up'} ${Math.abs(t.change_kg)} kg`
  const base = `${move} in ${t.weeks} week${t.weeks === 1 ? '' : 's'}.`
  if (t.status === 'none') return base
  const goal = type === 'cut' ? 'cut' : type === 'build' ? 'build' : 'maintenance phase'
  if (t.status === 'on_track') return `${base} On track for this ${goal}.`
  if (type === 'cut') return `${base} ${t.status === 'too_low' ? 'Faster than planned' : 'Too slow'} for this cut.`
  if (type === 'build') return `${base} ${t.status === 'too_low' ? 'Too slow' : 'Faster than planned'} for this build.`
  return `${base} Drifting ${t.status === 'too_low' ? 'down' : 'up'}, not maintaining.`
}

/** One small change, suggested only after 3 weeks in the phase and never applied automatically. */
export function phaseAdvice(phase: Phase, weighIns: WeighIn[], today: string): { delta: number; text: string } | null {
  if (daysBetween(phase.series_start, today) < 21 || daysBetween(phase.start_date, today) < 21) return null
  const t = weightTrend(weighIns.filter((w) => w.date >= phase.start_date), phase.type)
  if (!t.enough || t.status === 'none' || t.status === 'on_track') return null
  const delta = t.status === 'too_high' ? -125 : 125
  return { delta, text: `${weightSentence(t, phase.type)} Try ${delta > 0 ? 'adding' : 'cutting'} 125 kcal a day.` }
}

// ---------------------------------------------------------------- strength

/** Estimated 1-rep max, used only to compare sets. Never shown. */
const e1rm = (s: { weight_kg: number; reps: number }) => (s.weight_kg > 0 ? s.weight_kg * (1 + s.reps / 30) : s.reps)
const best = (rows: SetRow[]) => rows.reduce<SetRow | null>((b, s) => (!b || e1rm(s) > e1rm(b) ? s : b), null)

export type Direction = 'up' | 'flat' | 'down'
export function compareSets(now: SetRow, before: SetRow): Direction {
  // A bodyweight set and a weighted set are on different scales: more load is simply harder.
  if ((now.weight_kg > 0) !== (before.weight_kg > 0)) return now.weight_kg > 0 ? 'up' : 'down'
  const change = e1rm(now) / e1rm(before) - 1
  return change > 0.01 ? 'up' : change < -0.01 ? 'down' : 'flat'
}

export type Change = { dir: Direction; now: SetRow; vs: SetRow }
export type Strength = {
  exercise_id: string; name: string; latest: SetRow
  week: Change | null; month: Change | null; stalled: boolean
}

export function strength(sets: SetRow[], today: string): Strength[] {
  const groups = new Map<string, SetRow[]>()
  for (const s of sets) groups.set(s.exercise_id, [...(groups.get(s.exercise_id) ?? []), s])
  const out: Strength[] = []
  for (const [exercise_id, all] of groups) {
    const rows = [...all].sort((a, b) => a.date.localeCompare(b.date))
    const between = (from: number, to: number) =>
      best(rows.filter((s) => { const ago = daysBetween(s.date, today); return ago >= from && ago < to }))
    const month = between(0, 28)
    if (!month) continue // not trained recently
    const week = between(0, 7), prevWeek = between(7, 14), prevMonth = between(28, 56)
    const last4 = rows.slice(-4)
    out.push({
      exercise_id, name: rows[rows.length - 1].name, latest: week ?? month,
      week: week && prevWeek ? { dir: compareSets(week, prevWeek), now: week, vs: prevWeek } : null,
      month: prevMonth ? { dir: compareSets(month, prevMonth), now: month, vs: prevMonth } : null,
      stalled: last4.length === 4 && last4.slice(1).every((s) => compareSets(s, last4[0]) !== 'up'),
    })
  }
  return out.sort((a, b) => b.latest.date.localeCompare(a.latest.date) || a.name.localeCompare(b.name))
}

export const setText = (s: { weight_kg: number; reps: number }) =>
  s.weight_kg > 0 ? `${s.weight_kg} kg × ${s.reps}` : `${s.reps} reps`

export function changeText({ now, vs, dir }: Change, period: string): string {
  if (dir === 'flat') return `flat on last ${period}`
  const kg = r1(now.weight_kg - vs.weight_kg), reps = now.reps - vs.reps
  const amount = kg !== 0 && (kg > 0) === (dir === 'up') ? `${Math.abs(kg)} kg`
    : reps !== 0 && (reps > 0) === (dir === 'up') ? `${Math.abs(reps)} rep${Math.abs(reps) === 1 ? '' : 's'}` : ''
  return `${dir}${amount ? ' ' + amount : ''} on last ${period}`
}

// ---------------------------------------------------------------- weekly review

export function reviewFacts(input: {
  week: string; days: DayTotal[]; phases: Phase[]; workouts: WorkoutRow[]; weighIns: WeighIn[]; sets: SetRow[]
  titles: { date: string; title: string }[]
}) {
  const end = addDays(input.week, 6)
  const inWeek = <T>(rows: T[], f: (r: T) => string) => rows.filter((r) => f(r) >= input.week && f(r) <= end)
  const days = inWeek(input.days, (d) => d.date)
  const a = averages(days, input.phases)
  const phase = phaseFor(input.phases, end)
  const missed = days.filter((d) => isComplete(d, input.phases) && d.protein_g < 0.95 * phaseFor(input.phases, d.date)!.protein_g)
  const lifts = strength(input.sets.filter((s) => s.date <= end), end)
  const workouts = inWeek(input.workouts, (w) => w.logical_date)
  return {
    week_start: input.week, phase: phase?.type ?? 'custom',
    days_logged: a.loggedDays, days_complete: a.completeDays, days_empty: 7 - a.loggedDays,
    average: a.avg, target: a.target, days_protein_hit: a.proteinHit, days_calories_near_target: a.kcalNear,
    low_protein_days: missed.map((d) => ({
      weekday: new Date(toMs(d.date)).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' }),
      protein_g: Math.round(d.protein_g), meals: input.titles.filter((t) => t.date === d.date).map((t) => t.title),
    })),
    workouts: { gym: workouts.filter((w) => w.kind === 'gym').length, cardio: workouts.filter((w) => w.kind === 'cardio').length,
      sport: workouts.filter((w) => w.kind === 'sport').length },
    weight: weightSentence(weightTrend(input.weighIns.filter((w) => w.date <= end), phase?.type ?? 'custom'), phase?.type ?? 'custom'),
    lifts_up: lifts.filter((l) => l.week?.dir === 'up').map((l) => l.name),
    lifts_stalled: lifts.filter((l) => l.stalled).map((l) => l.name),
  }
}
export type ReviewFacts = ReturnType<typeof reviewFacts>

/** Used when there is too little data, and whenever the AI fails or invents a number. */
export function reviewTemplate(f: ReviewFacts): string {
  const w = f.workouts.gym + f.workouts.cardio + f.workouts.sport
  const train = `${w === 0 ? 'No' : w} workout${w === 1 ? '' : 's'} logged.`
  if (f.days_complete < 3)
    return `Only ${f.days_complete} full day${f.days_complete === 1 ? '' : 's'} of food logged. Nothing useful to say about your diet. ${train} Fix: log 5 full days this week.`
  const s = [`Protein hit on ${f.days_protein_hit} of ${f.days_complete} full days.`]
  const gap = f.average.kcal - f.target.kcal
  s.push(Math.abs(gap) <= 0.05 * f.target.kcal ? 'Calories were on target.' : `Calories averaged ${Math.abs(gap)} ${gap > 0 ? 'over' : 'under'} target.`)
  s.push(train)
  if (f.lifts_stalled.length) s.push(`${f.lifts_stalled[0]} has stalled.`)
  s.push(
    f.days_empty >= 2 ? `Fix: ${f.days_empty} days are empty. Log them this week.`
      : f.days_protein_hit < f.days_complete / 2 ? 'Fix: add protein to your lowest meal.'
      : w < 3 ? 'Fix: train at least 3 times.' : 'Fix: nothing big. Repeat it.',
  )
  return s.join(' ')
}

/** Every number in the text must already exist in the facts. */
export function onlyKnownNumbers(text: string, facts: unknown): boolean {
  const nums = (s: string) => (s.replace(/(\d),(?=\d{3})/g, '$1').match(/\d+(\.\d+)?/g) ?? []).map(Number)
  const known = new Set([...nums(JSON.stringify(facts)), 7])
  return nums(text).every((n) => known.has(n))
}

// ---------------------------------------------------------------- reminder

const group = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ',')

export function reminderText(d: { entries: number; kcal: number; protein_g: number }, phase: { kcal: number } | null): string {
  if (d.entries === 0) return 'No food logged today. 2 minutes to fix it.'
  if (phase && d.kcal < 0.8 * phase.kcal) return `Missing a meal? You're at ${group(d.kcal)} of ${group(phase.kcal)} kcal.`
  return `All logged. ${group(d.kcal)} kcal, protein ${group(d.protein_g)} g.`
}
