import { createClient } from '@supabase/supabase-js'
import { focusManager, QueryClient, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import {
  addDays, daysBetween, logicalDate, phaseFor, sumItems, weekStart,
  type DayTotal, type Item, type Phase, type SetRow, type WeighIn, type WorkoutRow,
} from '@shared/logic'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_KEY as string | undefined
export const configured = !!(url && key)
export const supabase = createClient(url || 'http://localhost', key || 'missing')

export type Settings = {
  timezone: string; day_cutoff_hour: number; reminder_enabled: boolean; reminder_time: string
  height_cm: number | null; birth_date: string | null; sex: 'male' | 'female' | null; activity_level: number; water_quick_ml: number[]
}
export type StoredItem = Item & { id?: string }
export type Meal = { id: string; name: string; categories: string[]; sort_order: number; last_used_at: string | null; use_count: number; archived: boolean; items: StoredItem[] }
export type Exercise = { id: string; name: string; muscle_group: string | null; archived: boolean }
export type Session = { id: string; name: string; exercise_ids: string[] }
export type Routine = { id: string; name: string; start_date: string | null; end_date: string | null; active: boolean; sessions: Session[] }
export type AppData = { settings: Settings; phases: Phase[]; meals: Meal[]; exercises: Exercise[]; routines: Routine[] }
export type FoodLog = { id: string; logical_date: string; logged_at: string; title: string; source: 'saved' | 'ai' | 'manual' | 'chat'; saved_meal_id: string | null; items: StoredItem[] }
export type Workout = WorkoutRow & { routine_session_id: string | null; notes: string | null; sets: { exercise_id: string; name: string; weight_kg: number; reps: number }[] }
export type Day = { date: string; food: FoodLog[]; water: { id: string; ml: number }[]; workouts: Workout[] }
export type Range = { days: DayTotal[]; workouts: WorkoutRow[]; water: { date: string; ml: number }[] }

export class ApiError extends Error {}
const offline = (m: string) => /fetch|network|load failed/i.test(m)

/** Database rules, in words. */
function friendly({ code, message }: { code?: string; message: string }): string {
  if (code === '23514' || code === '22003') return 'One of the values is out of range.'
  if (code === '23505') return 'That name is already used.'
  if (code === '42501' || code === 'PGRST301') return 'Sign out and in again.'
  return message
}

export async function rpc<T = void>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new ApiError(offline(error.message) ? 'No connection to the server' : friendly(error))
  return data as T
}

/** Calls the server function that talks to the AI and the push service. */
export async function api<T>(action: string, body: Record<string, unknown> = {}, seconds = 15): Promise<T> {
  const { data, error } = await supabase.functions.invoke('api', { body: { action, ...body }, signal: AbortSignal.timeout(seconds * 1000) })
  if (error) {
    const reply = await (error as { context?: Response }).context?.json?.().catch(() => null)
    throw new ApiError(reply?.error ?? 'No answer in time. Try again.')
  }
  return data as T
}

// Refresh when the window is clicked back into, not only when a hidden tab is shown again.
focusManager.setEventListener((check) => {
  const on = () => check()
  addEventListener('focus', on); document.addEventListener('visibilitychange', on)
  return () => { removeEventListener('focus', on); document.removeEventListener('visibilitychange', on) }
})

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 5_000, refetchOnWindowFocus: 'always', retry: 1 } },
})
export const refresh = (...keys: string[]) => keys.forEach((k) => void queryClient.invalidateQueries({ queryKey: [k] }))

export const useAppQuery = (enabled = true) => useQuery({ queryKey: ['app'], queryFn: () => rpc<AppData>('get_app'), enabled })
export const useApp = () => useAppQuery().data!
export const useDay = (d: string) => useQuery({ queryKey: ['day', d], queryFn: () => rpc<Day>('get_day', { d }), refetchInterval: 60_000 })
export const useRange = (d1: string, d2: string) => useQuery({ queryKey: ['range', d1, d2], queryFn: () => rpc<Range>('get_range', { d1, d2 }) })
export const useBody = (since: string) => useQuery({ queryKey: ['body', since], queryFn: () => rpc<WeighIn[]>('get_body', { since }) })
export const useSets = (since: string) => useQuery({ queryKey: ['sets', since], queryFn: () => rpc<SetRow[]>('get_sets', { since }) })
export const useReview = (today: string) => useQuery({
  queryKey: ['review', weekStart(today)], staleTime: Infinity, refetchOnWindowFocus: false, retry: false,
  queryFn: () => api<{ week_start: string; text: string } | null>('review', {}, 100),
})

/** Today's logical date. Moves on by itself at the cutoff. */
export function useToday(): string {
  const { timezone, day_cutoff_hour } = useApp().settings
  const now = () => logicalDate(new Date(), timezone, day_cutoff_hour)
  const [d, set] = useState(now)
  useEffect(() => {
    const tick = () => set(now())
    tick()
    const t = setInterval(tick, 30_000)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick) }
  }, [timezone, day_cutoff_hour])
  return d
}

/** Last week's review is rewritten when something is added to that week late. */
function reviewIfPast(d: string) {
  const settings = queryClient.getQueryData<AppData>(['app'])?.settings
  if (settings && d < weekStart(logicalDate(new Date(), settings.timezone, settings.day_cutoff_hour))) refresh('review')
}

/** Updates the day on screen at once, saves, and puts it back if the save fails. */
export async function changeDay(d: string, update: (day: Day) => Day, save: () => Promise<unknown>) {
  await queryClient.cancelQueries({ queryKey: ['day', d] })
  const before = queryClient.getQueryData<Day>(['day', d])
  if (before) queryClient.setQueryData(['day', d], update(before))
  try { await save() } catch (e) {
    if (before) queryClient.setQueryData(['day', d], before)
    throw e
  } finally {
    refresh('day', 'range')
    reviewIfPast(d)
  }
}
export const saveFood = (f: FoodLog) =>
  changeDay(f.logical_date, (day) => ({ ...day, food: [...day.food.filter((x) => x.id !== f.id), f].sort((a, b) => a.logged_at.localeCompare(b.logged_at)) }),
    () => rpc('save_food_log', { p: f })).then(() => refresh('app', 'recent'))
export const deleteFood = (f: FoodLog) =>
  changeDay(f.logical_date, (day) => ({ ...day, food: day.food.filter((x) => x.id !== f.id) }), () => rpc('delete_food_log', { p_id: f.id }))
export const addWater = (d: string, ml: number, id: string = crypto.randomUUID()) =>
  changeDay(d, (day) => ({ ...day, water: [...day.water, { id, ml }] }), () => rpc('add_water', { p_id: id, d, p_ml: ml })).then(() => id)
export const deleteWater = (d: string, id: string) =>
  changeDay(d, (day) => ({ ...day, water: day.water.filter((w) => w.id !== id) }), () => rpc('delete_water', { p_id: id }))
export async function saveWorkout(w: Omit<Workout, 'sets'> & { sets: { exercise_id: string; weight_kg: number; reps: number }[] }) {
  await rpc('save_workout', { p: w })
  refresh('day', 'range', 'sets')
  reviewIfPast(w.logical_date)
}
export async function deleteWorkout(id: string) { await rpc('delete_workout', { p_id: id }); refresh('day', 'range', 'sets') }

export const newFood = (date: string, title: string, items: Item[], source: FoodLog['source'], saved_meal_id: string | null = null, id: string = crypto.randomUUID()): FoodLog => ({
  id, logical_date: date, logged_at: new Date().toISOString(), title, source, saved_meal_id,
  items: items.map(({ name, qty, unit, kcal, protein_g, carbs_g, fat_g, fibre_g }) => ({ name, qty, unit, kcal, protein_g, carbs_g, fat_g, fibre_g })),
})

// ---------------------------------------------------------------- text

export const num = (n: number, digits = 0) => n.toLocaleString('en-IN', { maximumFractionDigits: digits })
export const dateText = (d: string, o: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) =>
  new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' })
export function dayName(d: string, today: string): string {
  const n = daysBetween(d, today)
  return n === 0 ? 'Today' : n === 1 ? 'Yesterday' : dateText(d, { weekday: 'short', day: 'numeric', month: 'short' })
}
export const phaseLabel = (p: Phase, d: string) => `${p.name}, week ${Math.max(1, Math.floor(daysBetween(p.series_start, d) / 7) + 1)}`
export const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')
export const activityText = (w: { duration_min: number | null; distance_km: number | null; kcal_burned: number | null }) =>
  [w.duration_min && `${num(w.duration_min)} min`, w.distance_km && `${num(w.distance_km, 2)} km`, w.kcal_burned != null && `${num(w.kcal_burned)} kcal burned`].filter(Boolean).join(' · ')

export { addDays, phaseFor, sumItems }
