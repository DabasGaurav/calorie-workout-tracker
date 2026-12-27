import { beforeAll, describe, expect, it } from 'vitest'
import { starter } from '../src/seed'
import { openDb, OTHER, USER } from './local/db.mjs'

let t: Awaited<ReturnType<typeof openDb>>
const D = '2026-12-27'
const uid = () => crypto.randomUUID()
const item = { name: 'Roti', qty: 2, unit: 'piece', kcal: 200, protein_g: 6, carbs_g: 36, fat_g: 3.5, fibre_g: 4 }
const food = (o = {}) => ({ id: uid(), logical_date: D, title: 'Lunch', source: 'manual', saved_meal_id: null, items: [item, item], ...o })
const as = (user: string) => ({ role: 'authenticated', user })

beforeAll(async () => {
  t = await openDb()
  await t.rpc('bootstrap', { p: starter(D) })
})

describe('setup', () => {
  it('creates starter data once', async () => {
    expect(await t.rpc('bootstrap', { p: starter(D) })).toBe(false)
    const app = await t.rpc('get_app')
    expect(app.meals).toHaveLength(18)
    expect(app.phases).toHaveLength(1)
    expect(app.settings).toMatchObject({ timezone: 'Asia/Kolkata', day_cutoff_hour: 5, reminder_time: '00:00:00' })
  })
})

describe('food', () => {
  it('saves an entry with its items, and saving it twice changes nothing', async () => {
    const f = food()
    await t.rpc('save_food_log', { p: f }); await t.rpc('save_food_log', { p: f })
    const day = await t.rpc('get_day', { d: D })
    expect(day.food).toHaveLength(1)
    expect(day.food[0].items).toHaveLength(2)
    const r = await t.rpc('get_range', { d1: D, d2: D })
    expect(r.days[0]).toMatchObject({ kcal: 400, protein_g: 12, entries: 1 })
    await t.rpc('delete_food_log', { p_id: f.id })
  })
  it('saves nothing at all when one item is invalid', async () => {
    const f = food({ items: [item, { ...item, kcal: -5 }] })
    await expect(t.rpc('save_food_log', { p: f })).rejects.toThrow()
    await expect(t.rpc('save_food_log', { p: food({ items: [] }) })).rejects.toThrow()
    expect((await t.rpc('get_day', { d: D })).food).toHaveLength(0)
  })
  it('keeps past entries when a saved meal changes', async () => {
    const meal = (await t.rpc('get_app')).meals[0]
    const f = food({ saved_meal_id: meal.id, source: 'saved', items: meal.items })
    await t.rpc('save_food_log', { p: f })
    await t.rpc('save_meal', { p: { ...meal, items: [item] } })
    expect((await t.rpc('get_day', { d: D })).food[0].items).toHaveLength(meal.items.length)
    const after = (await t.rpc('get_app')).meals.find((m: any) => m.id === meal.id)
    expect(after.items).toHaveLength(1)
    expect(after.use_count).toBe(1)
    await t.rpc('save_meal', { p: meal }); await t.rpc('delete_food_log', { p_id: f.id })
  })
  it('ignores a repeated water tap with the same id', async () => {
    const id = uid()
    await t.rpc('add_water', { p_id: id, d: D, p_ml: 250 }); await t.rpc('add_water', { p_id: id, d: D, p_ml: 250 })
    expect((await t.rpc('get_day', { d: D })).water).toHaveLength(1)
  })
})

describe('training', () => {
  it('keeps workouts and lift history when a routine changes', async () => {
    const [bench, squat, s1, s2, r1] = [uid(), uid(), uid(), uid(), uid()]
    await t.rpc('save_exercise', { p: { id: bench, name: 'Bench press' } }); await t.rpc('save_exercise', { p: { id: squat, name: 'Squat' } })
    await expect(t.rpc('save_exercise', { p: { id: uid(), name: 'bench PRESS' } })).rejects.toThrow()
    const routine = { id: r1, name: 'Jan', active: true, sessions: [{ id: s1, name: 'Push', exercise_ids: [bench] }, { id: s2, name: 'Legs', exercise_ids: [squat, bench] }] }
    await t.rpc('save_routine', { p: routine })
    await t.rpc('save_workout', { p: { id: uid(), logical_date: D, kind: 'gym', title: 'Push', routine_session_id: s1, sets: [{ exercise_id: bench, weight_kg: 60, reps: 8 }] } })
    await t.rpc('save_routine', { p: { ...routine, sessions: [{ id: s2, name: 'Legs', exercise_ids: [bench, squat] }] } })
    const app = await t.rpc('get_app')
    expect(app.routines[0].sessions).toEqual([{ id: s2, name: 'Legs', exercise_ids: [bench, squat] }])
    expect((await t.rpc('get_day', { d: D })).workouts[0]).toMatchObject({ title: 'Push', routine_session_id: null, sets: [{ weight_kg: 60, reps: 8 }] })
    await t.rpc('save_routine', { p: { id: uid(), name: 'Feb', active: true, sessions: [] } })
    expect((await t.rpc('get_app')).routines.filter((r: any) => r.active)).toHaveLength(1)
  })
})

describe('access', () => {
  const tables = async () => (await t.db.query<{ n: string; rls: boolean }>(`select relname n, relrowsecurity rls from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'`)).rows
  it('protects every table', async () => {
    const all = await tables()
    expect(all.length).toBeGreaterThan(15)
    for (const { n, rls } of all) {
      expect(rls, n).toBe(true)
      if (n === 'app_secrets') { await expect(t.as('authenticated', USER, (tx: any) => tx.query('select * from app_secrets'))).rejects.toThrow(/permission denied/); continue }
      await expect(t.as('anon', null, (tx: any) => tx.query(`select * from ${n}`)), n).rejects.toThrow(/permission denied/)
      expect((await t.as('authenticated', OTHER, (tx: any) => tx.query(`select * from ${n}`))).rows, n).toEqual([])
    }
  })
  it('blocks signed-out callers and keeps server functions private', async () => {
    const fns = (await t.db.query<{ n: string; anon: boolean; user: boolean }>(`select proname n, has_function_privilege('anon', oid, 'execute') anon, has_function_privilege('authenticated', oid, 'execute') "user" from pg_proc where pronamespace = 'public'::regnamespace`)).rows
    expect(fns.filter((f) => f.anon)).toEqual([])
    expect(fns.filter((f) => !f.user).map((f) => f.n).sort()).toEqual(['claim_due_reminders', 'drop_push', 'get_server_keys', 'init_push_keys', 'release_reminder'])
  })
  it("cannot read or change another person's entries", async () => {
    const f = food()
    await t.rpc('save_food_log', { p: f })
    expect((await t.rpc('get_day', { d: D }, as(OTHER))).food).toEqual([])
    await expect(t.rpc('save_food_log', { p: { ...f, title: 'Hijack' } }, as(OTHER))).rejects.toThrow()
    await t.rpc('delete_food_log', { p_id: f.id }, as(OTHER))
    expect((await t.rpc('get_day', { d: D })).food[0].title).toBe('Lunch')
  })
})

describe('nightly reminder', () => {
  const claim = (at: string) => t.rpc('claim_due_reminders', { p_now: at }, { role: 'service_role', user: null as any })
  it('is sent once, at midnight, about the day that is ending', async () => {
    expect(await claim('2026-12-28T00:01:00+05:30')).toEqual([]) // no device yet
    await t.rpc('save_push', { p: { endpoint: 'https://push.example/1', keys: { p256dh: 'a', auth: 'b' } } })
    expect(await claim('2026-12-27T23:59:00+05:30')).toEqual([])
    const due = await claim('2026-12-28T00:03:00+05:30')
    expect(due).toHaveLength(1)
    expect(due[0]).toMatchObject({ user_id: USER, date: D, entries: 1, phase: { kcal: 2725 } })
    expect(await claim('2026-12-28T00:08:00+05:30')).toEqual([])
    expect(await claim('2026-12-29T00:45:00+05:30')).toEqual([]) // too late after an outage
    expect(await claim('2026-12-30T00:00:00+05:30')).toHaveLength(1)
  })
  it('can be retried after a failed send, moved, and turned off', async () => {
    await t.rpc('release_reminder', { p_user: USER, d: '2026-12-29' }, { role: 'service_role', user: null as any })
    expect(await claim('2026-12-30T00:05:00+05:30')).toHaveLength(1)
    await t.rpc('save_settings', { p: { reminder_time: '22:30' } })
    expect(await claim('2026-12-31T22:35:00+05:30')).toMatchObject([{ date: '2026-12-31' }])
    await t.rpc('save_settings', { p: { reminder_enabled: false } })
    expect(await claim('2027-01-01T22:35:00+05:30')).toEqual([])
    expect((await t.rpc('get_app')).settings).toMatchObject({ day_cutoff_hour: 5, reminder_enabled: false })
  })
  it('rejects a time zone that does not exist', async () => {
    await expect(t.rpc('save_settings', { p: { timezone: 'Mars/Base' } })).rejects.toThrow()
  })
})
