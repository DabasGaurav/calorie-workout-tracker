import { useMemo, useRef, useState } from 'react'
import { addDays, setText, type SetRow } from '@shared/logic'
import type { ActivityEstimate } from '@shared/schemas'
import {
  activityText, api, dateText, dayName, deleteWorkout, message, queryClient, refresh, rpc, saveWorkout, useApp, useRange, useSets, useToday,
  type Day, type Exercise, type Routine, type Session, type Workout,
} from './lib'
import { Card, Chips, DateField, Empty, ErrorBox, Icon, Labeled, NumField, Sheet, Skeleton, Stepper, useRun, useToast } from './ui'

type Entry = { w: number | null; r: number | null }
type GymDraft = { id: string; date: string; title: string; session: string | null; ids: string[]; rows: Record<string, Entry>; editing?: boolean }
const DRAFT = 'gym-draft'
const readDraft = (): GymDraft | null => { try { return JSON.parse(localStorage.getItem(DRAFT) ?? 'null') } catch { return null } }

export function Train() {
  const { routines } = useApp()
  const today = useToday(), toast = useToast()
  const [gym, setGym] = useState<GymDraft | null>(null)
  const [activity, setActivity] = useState<ActivityDraft | null>(null)
  const [routine, setRoutine] = useState<Routine | null>(null)
  const [listing, setListing] = useState(false)
  const recent = useRange(addDays(today, -27), today)
  const saved = readDraft()
  const active = routines.find((r) => r.active)

  const start = (s: Session | null) => setGym({ id: crypto.randomUUID(), date: today, title: s?.name ?? 'Gym', session: s?.id ?? null, ids: s?.exercise_ids ?? [], rows: {} })
  async function edit(id: string, date: string) {
    try {
      const day = await queryClient.fetchQuery({ queryKey: ['day', date], queryFn: () => rpc<Day>('get_day', { d: date }) })
      const w = day.workouts.find((x) => x.id === id)
      if (!w) return
      if (w.kind === 'gym') setGym({ id, date, title: w.title, session: w.routine_session_id, ids: w.sets.map((s) => s.exercise_id), rows: Object.fromEntries(w.sets.map((s) => [s.exercise_id, { w: s.weight_kg, r: s.reps }])), editing: true })
      else setActivity({ ...w, kind: w.kind, date, editing: w })
    } catch (e) { toast({ text: message(e), bad: true }) }
  }
  const newRoutine = (): Routine => ({ id: crypto.randomUUID(), name: '', start_date: today, end_date: null, active: true, sessions: [{ id: crypto.randomUUID(), name: '', exercise_ids: [] }] })

  return (
    <div className="grid gap-4 min-[900px]:grid-cols-2 min-[900px]:items-start">
      <div className="space-y-4">
        <h1 className="flex min-h-11 items-center text-lg font-semibold">What did you train?</h1>
        {saved && !gym && <button className="card flex w-full items-center justify-between p-4 text-left" onClick={() => setGym(saved)}><span>Continue {saved.title}<span className="block text-sm text-mute">Not finished yet</span></span><Icon name="right" /></button>}
        <Card title={active ? active.name : 'Gym'} action={<button className="btn btn-text -my-2 -mr-2 text-sm" onClick={() => (active ? setRoutine(active) : routines.length ? setListing(true) : setRoutine(newRoutine()))}>{active ? 'Edit routine' : 'Set up routine'}</button>}>
          {!active && <Empty text="No routine yet. Set one up, or log a one-off session." />}
          <div className="grid grid-cols-2 gap-2">
            {active?.sessions.map((s) => <button key={s.id} className="btn btn-soft min-h-14" onClick={() => start(s)}>{s.name}</button>)}
            <button className="btn btn-line min-h-14" onClick={() => start(null)}>Other gym</button>
          </div>
        </Card>
        <div className="grid grid-cols-2 gap-2">
          <button className="btn btn-line min-h-14" onClick={() => setActivity(blankActivity('cardio', today))}>Cardio</button>
          <button className="btn btn-line min-h-14" onClick={() => setActivity(blankActivity('sport', today))}>Sport</button>
        </div>
        {routines.length > 0 && <button className="btn btn-text" onClick={() => setListing(true)}>All routines</button>}
      </div>
      <Card title="Last 4 weeks" className="min-[900px]:mt-15">
        {recent.error ? <ErrorBox error={recent.error} retry={() => recent.refetch()} /> : !recent.data ? <Skeleton h={120} /> : recent.data.workouts.length === 0 ? <Empty text="No workouts yet." /> : (
          <div className="list">{[...recent.data.workouts].reverse().map((w) => (
            <button key={w.id} className="row w-full justify-between gap-3 py-1.5 text-left" onClick={() => edit(w.id, w.logical_date)}>
              <span className="min-w-0"><span className="block truncate">{w.title}</span>{w.kind !== 'gym' && <span className="block text-sm text-mute">{activityText(w)}</span>}</span>
              <span className="flex-none text-sm text-mute">{dayName(w.logical_date, today)}</span>
            </button>
          ))}</div>
        )}
      </Card>
      {gym && <GymSheet draft={gym} onClose={() => setGym(null)} />}
      {activity && <ActivitySheet draft={activity} onClose={() => setActivity(null)} />}
      {listing && !routine && <RoutineList onClose={() => setListing(false)} onOpen={setRoutine} create={() => setRoutine(newRoutine())} />}
      {routine && <RoutineEditor key={routine.id} routine={routine} onClose={() => { setRoutine(null); setListing(false) }} />}
    </div>
  )
}

function GymSheet({ draft, onClose }: { draft: GymDraft; onClose: () => void }) {
  const { exercises } = useApp()
  const today = useToday(), run = useRun()
  const [d, setD] = useState(draft)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  const history = useSets(addDays(today, -365)).data
  const last = useMemo(() => {
    const m = new Map<string, SetRow>()
    for (const s of history ?? []) if (s.workout_id !== d.id && s.date <= d.date) m.set(s.exercise_id, s)
    return m
  }, [history, d.id, d.date])
  // Every keystroke is kept on the device, so closing the app mid-workout loses nothing.
  const change = (n: GymDraft) => { setD(n); if (!n.editing) localStorage.setItem(DRAFT, JSON.stringify(n)) }
  const put = (id: string, e: Partial<Entry>) => change({ ...d, rows: { ...d.rows, [id]: { ...(d.rows[id] ?? { w: null, r: null }), ...e } } })
  const name = (id: string) => exercises.find((e) => e.id === id)?.name ?? 'Exercise'
  const clear = () => { if (!d.editing) localStorage.removeItem(DRAFT) }

  async function finish() {
    const sets = []
    for (const id of d.ids) {
      const e = d.rows[id]
      if (!e || (e.r == null && e.w == null)) continue
      const w = e.w ?? last.get(id)?.weight_kg
      if (w == null) return setError(`Add a weight for ${name(id)}. Use 0 for bodyweight.`)
      if (!e.r) return setError(`Add reps for ${name(id)}.`)
      sets.push({ exercise_id: id, weight_kg: w, reps: Math.round(e.r) })
    }
    if (!sets.length) return setError('Fill in at least one exercise.')
    const w = { id: d.id, logical_date: d.date, kind: 'gym' as const, title: d.title.trim() || 'Gym', routine_session_id: d.session, duration_min: null, distance_km: null, kcal_burned: null, notes: null, sets }
    if (await run(() => saveWorkout(w), { text: `${w.title} saved`, undo: d.editing ? undefined : () => deleteWorkout(w.id) })) { clear(); onClose() }
  }
  if (adding) return <ExercisePicker skip={d.ids} onClose={() => setAdding(false)} onPick={(id) => { change({ ...d, ids: [...d.ids, id] }); setAdding(false) }} />
  return (
    <Sheet title={d.title} onClose={onClose} footer={<>{error && <p className="mb-2" role="alert">{error}</p>}<button className="btn btn-main w-full" onClick={finish}>{d.editing ? 'Save' : 'Finish'}</button></>}>
      <div className="mb-3 flex items-center justify-between gap-3"><p className="text-sm text-mute">Top set for each. Leave the rest blank.</p><DateField value={d.date} max={today} onChange={(date) => change({ ...d, date })} /></div>
      {!d.session && <input className="field mb-3" aria-label="Session name" value={d.title} maxLength={60} onChange={(e) => change({ ...d, title: e.target.value })} />}
      <div className="space-y-2">
        {d.ids.map((id) => { const l = last.get(id), e = d.rows[id]; return (
          <div key={id} className="card p-3">
            <div className="flex items-start justify-between"><div className="min-w-0"><div className="truncate">{name(id)}</div><div className="text-sm text-mute">{l ? `Last: ${setText(l)}, ${dateText(l.date)}` : 'First time'}</div></div>
              <button className="icon-btn -mt-2 -mr-2" aria-label={`Remove ${name(id)}`} onClick={() => change({ ...d, ids: d.ids.filter((x) => x !== id) })}><Icon name="close" size={16} /></button></div>
            <div className="mt-2 flex items-center gap-2">
              <Stepper label={`${name(id)} weight`} value={e?.w ?? null} step={2.5} min={0} from={l?.weight_kg} placeholder={l ? String(l.weight_kg) : 'kg'} onChange={(w) => put(id, { w })} /><span className="text-sm text-mute">kg</span>
              <NumField label={`${name(id)} reps`} int value={e?.r ?? null} placeholder={l ? String(l.reps) : 'reps'} onChange={(r) => put(id, { r })} className="!w-20" /><span className="text-sm text-mute">reps</span>
            </div>
          </div>
        ) })}
      </div>
      <button className="btn btn-text mt-1" onClick={() => setAdding(true)}><Icon name="plus" size={16} />Add exercise</button>
      <button className="btn btn-text !text-ink float-right mt-1" onClick={async () => { if (d.editing) { if (await run(() => deleteWorkout(d.id), { text: 'Workout deleted', undo: () => saveWorkout({ id: d.id, logical_date: draft.date, kind: 'gym', title: draft.title, routine_session_id: draft.session, duration_min: null, distance_km: null, kcal_burned: null, notes: null, sets: draft.ids.map((id) => ({ exercise_id: id, weight_kg: draft.rows[id].w!, reps: draft.rows[id].r! })) }) })) onClose() } else { clear(); onClose() } }}>{d.editing ? 'Delete' : 'Discard'}</button>
    </Sheet>
  )
}

function ExercisePicker({ skip, onPick, onClose }: { skip: string[]; onPick: (id: string) => void; onClose: () => void }) {
  const { exercises } = useApp()
  const [q, setQ] = useState('')
  const run = useRun()
  const text = q.trim().toLowerCase()
  const list = exercises.filter((e) => !e.archived && !skip.includes(e.id) && e.name.toLowerCase().includes(text))
  const exact = exercises.find((e) => e.name.toLowerCase() === text)
  async function create() {
    const e: Exercise = exact ? { ...exact, archived: false } : { id: crypto.randomUUID(), name: q.trim(), muscle_group: null, archived: false }
    if (await run(async () => { await rpc('save_exercise', { p: e }); await queryClient.invalidateQueries({ queryKey: ['app'] }) })) onPick(e.id)
  }
  return (
    <Sheet title="Add exercise" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (list.length === 1 && exact) onPick(list[0].id); else if (text && !(exact && skip.includes(exact.id))) void create() }}>
        <input className="field" data-focus placeholder="Exercise name" aria-label="Exercise name" maxLength={80} value={q} onChange={(e) => setQ(e.target.value)} />
        {text && (!exact || exact.archived) && <button className="btn btn-soft mt-2 w-full">Create "{q.trim()}"</button>}
      </form>
      <div className="list mt-2">{list.map((e) => <button key={e.id} className="row w-full text-left" onClick={() => onPick(e.id)}>{e.name}</button>)}</div>
    </Sheet>
  )
}

// ---------------------------------------------------------------- cardio and sport

export type ActivityDraft = ActivityEstimate & { date: string; ready?: boolean; editing?: Workout }
const blankActivity = (kind: 'cardio' | 'sport', date: string): ActivityDraft => ({ kind, title: '', duration_min: null, distance_km: null, kcal_burned: null, date })

export function ActivitySheet({ draft, onClose, onSaved }: { draft: ActivityDraft; onClose: () => void; onSaved?: () => void }) {
  const today = useToday(), run = useRun()
  const [d, setD] = useState<ActivityDraft>({ ...draft, date: draft.editing?.logical_date ?? draft.date })
  const [form, setForm] = useState(!!draft.ready || !!draft.editing)
  const id = useRef(draft.editing?.id ?? crypto.randomUUID())
  const [text, setText_] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function estimate() {
    if (!text.trim() || busy) return
    setBusy(true); setError('')
    try { setD({ ...(await api<ActivityEstimate>('activity', { text })), date: d.date }); setForm(true) } catch (e) { setError(message(e)) }
    setBusy(false)
  }
  async function save() {
    const w = { id: id.current, logical_date: d.date, kind: d.kind, title: d.title.trim() || (d.kind === 'cardio' ? 'Cardio' : 'Sport'), routine_session_id: null, notes: null,
      duration_min: d.duration_min || null, distance_km: d.distance_km || null, kcal_burned: d.kcal_burned, sets: [] }
    if (await run(() => saveWorkout(w), { text: `${w.title} saved`, undo: draft.editing ? undefined : () => deleteWorkout(w.id) })) { onSaved?.(); onClose() }
  }
  return (
    <Sheet title={draft.editing ? 'Edit workout' : d.kind === 'cardio' ? 'Cardio' : 'Sport'} onClose={onClose} footer={form && <button className="btn btn-main w-full" onClick={save}>{draft.editing ? 'Save' : 'Log'}</button>}>
      {!form ? (
        <form onSubmit={(e) => { e.preventDefault(); void estimate() }}>
          <input className="field" data-focus enterKeyHint="go" aria-label="What did you do?" maxLength={500} placeholder={d.kind === 'cardio' ? 'Ran 5 km in 28 min' : 'Football 60 min, hard'} value={text} onChange={(e) => setText_(e.target.value)} />
          {error && <p className="mt-2" role="alert">{error}</p>}
          <div className="mt-2 flex gap-2">
            <button className="btn btn-soft flex-1" disabled={busy || !text.trim()}>{busy ? 'Estimating…' : error ? 'Try again' : 'Estimate'}</button>
            <button type="button" className="btn btn-line flex-1" onClick={() => { setD({ ...d, title: text.trim() }); setForm(true) }}>Enter manually</button>
          </div>
        </form>
      ) : (
        <div className="space-y-3">
          <Chips label="Type" options={[['cardio', 'Cardio'], ['sport', 'Sport']]} value={d.kind} onChange={(kind) => setD({ ...d, kind })} />
          <Labeled label="Name"><input className="field" value={d.title} maxLength={120} onChange={(e) => setD({ ...d, title: e.target.value })} /></Labeled>
          <div className="grid grid-cols-3 gap-2">
            <Labeled label="Minutes"><NumField label="Minutes" value={d.duration_min} onChange={(v) => setD({ ...d, duration_min: v })} /></Labeled>
            <Labeled label="Distance, km"><NumField label="Distance in km" value={d.distance_km} onChange={(v) => setD({ ...d, distance_km: v })} /></Labeled>
            <Labeled label="kcal burned"><NumField label="Calories burned" value={d.kcal_burned} onChange={(v) => setD({ ...d, kcal_burned: v })} /></Labeled>
          </div>
          <Labeled label="Date"><DateField value={d.date} max={today} onChange={(date) => setD({ ...d, date })} /></Labeled>
          <p className="text-sm text-mute">Calories burned are rough, and don't change your food target.</p>
          {draft.editing && <button className="btn btn-text !text-ink -ml-2" onClick={async () => { const w = draft.editing!; if (await run(() => deleteWorkout(w.id), { text: 'Workout deleted', undo: () => saveWorkout(w) })) onClose() }}>Delete</button>}
        </div>
      )}
    </Sheet>
  )
}

// ---------------------------------------------------------------- routines

function RoutineList({ onClose, onOpen, create }: { onClose: () => void; onOpen: (r: Routine) => void; create: () => void }) {
  const { routines } = useApp()
  const today = useToday()
  return (
    <Sheet title="Routines" onClose={onClose} footer={<button className="btn btn-main w-full" onClick={create}>New routine</button>}>
      <div className="list">{routines.map((r) => (
        <div key={r.id} className="row gap-2">
          <button className="min-h-14 min-w-0 flex-1 text-left" onClick={() => onOpen(r)}><span className="block truncate">{r.name}{r.active && <span className="text-sm text-accent"> · in use</span>}</span><span className="block truncate text-sm text-mute">{r.sessions.map((s) => s.name).join(', ')}</span></button>
          <button className="btn btn-text text-sm" onClick={() => onOpen({ ...r, id: crypto.randomUUID(), name: `${r.name} copy`, start_date: today, end_date: null, active: true, sessions: r.sessions.map((s) => ({ ...s, id: crypto.randomUUID() })) })}>Duplicate</button>
        </div>
      ))}</div>
    </Sheet>
  )
}

function RoutineEditor({ routine, onClose }: { routine: Routine; onClose: () => void }) {
  const { exercises, routines } = useApp()
  const run = useRun()
  const [r, setR] = useState(routine)
  const [adding, setAdding] = useState<string | null>(null)
  const exists = routines.some((x) => x.id === r.id)
  const put = (id: string, f: (s: Session) => Session) => setR({ ...r, sessions: r.sessions.map((s) => (s.id === id ? f(s) : s)) })
  const move = <T,>(a: T[], i: number, by: number) => { const b = [...a]; const [x] = b.splice(i, 1); b.splice(i + by, 0, x); return b }
  const sessions = r.sessions.filter((s) => s.name.trim() || s.exercise_ids.length)
  async function save() {
    const p = { ...r, name: r.name.trim() || 'My routine', sessions: sessions.map((s, i) => ({ ...s, name: s.name.trim() || `Session ${i + 1}` })) }
    if (await run(() => rpc('save_routine', { p }), { text: 'Routine saved' })) { refresh('app'); onClose() }
  }
  if (adding) return <ExercisePicker skip={r.sessions.find((s) => s.id === adding)!.exercise_ids} onClose={() => setAdding(null)} onPick={(id) => { put(adding, (s) => ({ ...s, exercise_ids: [...s.exercise_ids, id] })); setAdding(null) }} />
  return (
    <Sheet title={exists ? 'Edit routine' : 'New routine'} onClose={onClose} footer={<button className="btn btn-main w-full" disabled={!sessions.length} onClick={save}>Save routine</button>}>
      <Labeled label="Name"><input className="field" placeholder="January" maxLength={80} value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} /></Labeled>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Labeled label="From"><input type="date" className="field" value={r.start_date ?? ''} onChange={(e) => setR({ ...r, start_date: e.target.value || null })} /></Labeled>
        <Labeled label="Until (optional)"><input type="date" className="field" value={r.end_date ?? ''} onChange={(e) => setR({ ...r, end_date: e.target.value || null })} /></Labeled>
      </div>
      <label className="row mt-2 gap-3"><input type="checkbox" className="size-5 accent-accent" checked={r.active} onChange={(e) => setR({ ...r, active: e.target.checked })} />Use this routine now</label>
      <div className="mt-2 space-y-3">
        {r.sessions.map((s, n) => (
          <div key={s.id} className="card p-3">
            <div className="flex gap-1"><input className="field" aria-label={`Session ${n + 1} name`} placeholder="Session name, like Push" maxLength={60} value={s.name} onChange={(e) => put(s.id, (x) => ({ ...x, name: e.target.value }))} />
              <button className="icon-btn" aria-label={`Remove session ${s.name || n + 1}`} onClick={() => setR({ ...r, sessions: r.sessions.filter((x) => x.id !== s.id) })}><Icon name="close" size={16} /></button></div>
            {s.exercise_ids.map((id, i) => { const name = exercises.find((e) => e.id === id)?.name ?? ''; return (
              <div key={id} className="row"><span className="min-w-0 flex-1 truncate pl-1">{name}</span>
                <button className="icon-btn" disabled={i === 0} aria-label={`Move ${name} up`} onClick={() => put(s.id, (x) => ({ ...x, exercise_ids: move(x.exercise_ids, i, -1) }))}><Icon name="up" size={16} /></button>
                <button className="icon-btn" disabled={i === s.exercise_ids.length - 1} aria-label={`Move ${name} down`} onClick={() => put(s.id, (x) => ({ ...x, exercise_ids: move(x.exercise_ids, i, 1) }))}><Icon name="down" size={16} /></button>
                <button className="icon-btn" aria-label={`Remove ${name}`} onClick={() => put(s.id, (x) => ({ ...x, exercise_ids: x.exercise_ids.filter((y) => y !== id) }))}><Icon name="close" size={16} /></button></div>
            ) })}
            <button className="btn btn-text" onClick={() => setAdding(s.id)}><Icon name="plus" size={16} />Add exercise</button>
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between"><button className="btn btn-text" onClick={() => setR({ ...r, sessions: [...r.sessions, { id: crypto.randomUUID(), name: '', exercise_ids: [] }] })}><Icon name="plus" size={16} />Add session</button>
        {exists && <button className="btn btn-text !text-ink" onClick={async () => { if (await run(() => rpc('delete_routine', { p_id: r.id }), { text: 'Routine deleted', undo: async () => { await rpc('save_routine', { p: routine }); refresh('app') } })) { refresh('app'); onClose() } }}>Delete</button>}</div>
    </Sheet>
  )
}
