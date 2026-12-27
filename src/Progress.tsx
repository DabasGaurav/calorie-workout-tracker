import { useState } from 'react'
import { addDays, averages, changeText, daysBetween, phaseAdvice, phaseFor, setText, strength, weightSentence, weightTrend, type Strength } from '@shared/logic'
import { dateText, num, refresh, rpc, useApp, useBody, useRange, useReview, useSets, useToday } from './lib'
import { Bar, Card, DateField, Empty, ErrorBox, Icon, Labeled, Line, NumField, Sheet, Skeleton, useRun } from './ui'

export function Progress({ openDay, openPhase }: { openDay: (d: string) => void; openPhase: (delta?: number) => void }) {
  return (
    <div>
      <h1 className="mb-3 flex min-h-11 items-center text-lg font-semibold">Progress</h1>
      <div className="grid gap-4 min-[900px]:grid-cols-2 min-[900px]:items-start">
        <div className="space-y-4"><Review /><Calendar openDay={openDay} /></div>
        <div className="space-y-4"><Food /><Weight openPhase={openPhase} /><Lifts /></div>
      </div>
    </div>
  )
}

function Review() {
  const today = useToday(), q = useReview(today)
  return (
    <Card title="Last week">
      {q.isLoading ? <Skeleton h={72} /> : q.error ? <Empty text="Couldn't load the review." action={<button className="btn btn-line" onClick={() => q.refetch()}>Try again</button>} />
        : q.data ? <p data-testid="review">{q.data.text}</p> : <p className="text-mute">Your first review comes on Monday.</p>}
    </Card>
  )
}

function Calendar({ openDay }: { openDay: (d: string) => void }) {
  const today = useToday()
  const [month, setMonth] = useState(today.slice(0, 7))
  const [touch, setTouch] = useState<number | null>(null)
  const first = `${month}-01`, next = addDays(first, 32).slice(0, 7), last = addDays(`${next}-01`, -1)
  const q = useRange(first, last)
  const food = new Set(q.data?.days.filter((d) => d.entries > 0).map((d) => d.date)), train = new Set(q.data?.workouts.map((w) => w.logical_date))
  const pad = (new Date(first + 'T00:00:00Z').getUTCDay() + 6) % 7
  const days = Array.from({ length: daysBetween(first, last) + 1 }, (_, i) => addDays(first, i))
  const back = () => setMonth(addDays(first, -1).slice(0, 7)), fwd = () => { if (next <= today.slice(0, 7)) setMonth(next) }
  return (
    <Card title={dateText(first, { month: 'long', year: 'numeric' })} action={<span className="-my-2 -mr-3 flex">
      <button className="icon-btn" aria-label="Previous month" onClick={back}><Icon name="left" size={16} /></button>
      <button className="icon-btn" aria-label="Next month" disabled={next > today.slice(0, 7)} onClick={fwd}><Icon name="right" size={16} /></button></span>}>
      {q.error && <ErrorBox error={q.error} retry={() => q.refetch()} />}
      <div className="grid grid-cols-7 text-center" onTouchStart={(e) => setTouch(e.touches[0].clientX)} onTouchEnd={(e) => { if (touch == null) return; const dx = e.changedTouches[0].clientX - touch; if (dx > 50) back(); else if (dx < -50) fwd(); setTouch(null) }}>
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <div key={i} className="pb-1 text-sm text-mute" aria-hidden="true">{d}</div>)}
        {days.map((d, i) => (
          <button key={d} style={i === 0 ? { gridColumnStart: pad + 1 } : undefined} disabled={d > today} onClick={() => openDay(d)}
            aria-label={`${dateText(d)}: ${[food.has(d) && 'food logged', train.has(d) && 'workout'].filter(Boolean).join(', ') || 'empty'}`}
            className={`flex h-12 flex-col items-center justify-center rounded-xl ${d === today ? 'bg-tint font-semibold' : ''}`}>
            {Number(d.slice(8))}
            <span className="flex h-2 items-center gap-1" aria-hidden="true">
              {food.has(d) && <i className="size-1.5 rounded-full bg-accent" />}{train.has(d) && <i className="size-1.5 bg-carbs" />}</span>
          </button>
        ))}
      </div>
      <p className="mt-2 flex gap-4 text-sm text-mute"><span className="flex items-center gap-1.5"><i className="size-1.5 rounded-full bg-accent" />Food</span><span className="flex items-center gap-1.5"><i className="size-1.5 bg-carbs" />Workout</span></p>
    </Card>
  )
}

function Food() {
  const { phases } = useApp()
  const today = useToday()
  // Today is still being eaten, so the 7 days end yesterday.
  const q = useRange(addDays(today, -7), addDays(today, -1))
  if (!q.data) return <Card title="Food, last 7 days">{q.error ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : <Skeleton h={140} />}</Card>
  const a = averages(q.data.days, phases)
  const gap = a.avg.kcal - a.target.kcal
  const p = a.target.kcal ? Math.abs(gap) / a.target.kcal : 0
  return (
    <Card title="Food, last 7 days">
      {!a.completeDays ? <Empty text="No full days logged in the last 7 days." /> : <>
        <p>{p <= 0.05 ? 'Calories on target' : `${num(Math.abs(gap))} kcal ${gap > 0 ? 'over' : 'under'} a day`}, protein hit {a.proteinHit} of {a.completeDays} days.</p>
        <div className="mt-3 space-y-2.5">
          {([['Calories', 'kcal', 'accent', 'kcal'], ['Protein', 'protein_g', 'protein', 'g'], ['Carbs', 'carbs_g', 'carbs', 'g'], ['Fat', 'fat_g', 'fat', 'g'], ['Fibre', 'fibre_g', 'mute', 'g']] as const).map(([n, k, c, u]) => (
            <div key={k} className="grid grid-cols-[64px_1fr_auto] items-center gap-3"><span className="text-sm text-mute">{n}</span><Bar value={a.avg[k]} max={a.target[k]} color={c} />
              <span className="min-w-28 text-right text-sm"><b className="font-semibold">{num(a.avg[k])}</b> <span className="text-mute">/ {num(a.target[k])} {u}</span></span></div>
          ))}
        </div>
        <p className="mt-3 text-sm text-mute">Based on {a.completeDays} of 7 days.</p>
      </>}
    </Card>
  )
}

function Weight({ openPhase }: { openPhase: (delta?: number) => void }) {
  const { phases } = useApp()
  const today = useToday()
  const q = useBody(addDays(today, -120))
  const [adding, setAdding] = useState(false)
  const phase = phaseFor(phases, today)!
  const rows = q.data ?? []
  const advice = phaseAdvice(phase, rows, today)
  const last = rows.at(-1)
  return (
    <Card title="Weight" action={<button className="btn btn-text -my-2 -mr-2 text-sm" onClick={() => setAdding(true)}>Weigh in</button>}>
      {!q.data ? (q.error ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : <Skeleton h={120} />) : !last ? <Empty text="No weigh-ins yet. Once or twice a week is enough." /> : <>
        <p><b className="text-lg font-semibold">{num(last.weight_kg, 1)} kg</b> <span className="text-sm text-mute">{dateText(last.date)}{last.waist_cm ? ` · waist ${num(last.waist_cm, 1)} cm` : ''}</span></p>
        <p>{weightSentence(weightTrend(rows, phase.type), phase.type)}</p>
        <div className="mt-2"><Line points={rows.map((r) => ({ x: daysBetween(rows[0].date, r.date), y: r.weight_kg }))} /></div>
        {advice && <div className="mt-3 border-t border-line pt-3"><p>Try {advice.delta > 0 ? 'adding' : 'cutting'} 125 kcal a day.</p><button className="btn btn-soft mt-2" onClick={() => openPhase(advice.delta)}>Review targets</button></div>}
      </>}
      {adding && <WeighIn last={last?.weight_kg} onClose={() => setAdding(false)} />}
    </Card>
  )
}

function WeighIn({ last, onClose }: { last?: number; onClose: () => void }) {
  const today = useToday(), run = useRun()
  const [date, setDate] = useState(today), [kg, setKg] = useState<number | null>(null), [waist, setWaist] = useState<number | null>(null)
  const ok = kg != null && kg >= 25 && kg <= 300 && (waist == null || (waist >= 30 && waist <= 250))
  return (
    <Sheet title="Weigh in" onClose={onClose} footer={<button className="btn btn-main w-full" disabled={!ok} onClick={async () => { if (await run(() => rpc('save_weigh_in', { d: date, kg, waist }), { text: 'Weight saved' })) { refresh('body'); onClose() } }}>Save</button>}>
      <div className="grid grid-cols-2 gap-3">
        <Labeled label="Weight, kg"><NumField autoFocus label="Weight in kg" value={kg} onChange={setKg} placeholder={last ? String(last) : ''} /></Labeled>
        <Labeled label="Waist, cm (optional)"><NumField label="Waist in cm" value={waist} onChange={setWaist} /></Labeled>
      </div>
      <div className="mt-3"><Labeled label="Date"><DateField value={date} max={today} onChange={setDate} /></Labeled></div>
    </Sheet>
  )
}

const Arrow = ({ s }: { s: Strength }) => { const d = (s.month ?? s.week)?.dir; return <span className={d === 'up' ? 'text-accent' : 'text-mute'}><Icon size={16} name={d ?? 'flat'} /></span> }

function Lifts() {
  const today = useToday()
  const q = useSets(addDays(today, -180))
  const [open, setOpen] = useState<Strength | null>(null)
  const list = strength(q.data ?? [], today)
  const up = list.filter((s) => (s.month ?? s.week)?.dir === 'up').length, compared = list.filter((s) => s.month || s.week).length
  return (
    <Card title="Strength">
      {!q.data ? (q.error ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : <Skeleton h={120} />) : !list.length ? <Empty text="No lifts in the last 4 weeks." /> : <>
        {compared > 0 && <p className="mb-1">{up} of {compared} lifts going up.</p>}
        <div className="list">{list.map((s) => (
          <button key={s.exercise_id} className="row w-full gap-3 py-1.5 text-left" onClick={() => setOpen(s)}>
            {s.week || s.month ? <Arrow s={s} /> : <span className="w-4" />}
            <span className="min-w-0 flex-1"><span className="flex justify-between gap-2"><span className="truncate">{s.name}</span><span className="flex-none">{setText(s.latest)}</span></span>
              <span className="block text-sm text-mute">{[s.week && changeText(s.week, 'week'), s.month && changeText(s.month, 'month'), s.stalled && 'stalled'].filter(Boolean).join(' · ') || 'Nothing to compare yet'}</span></span>
          </button>
        ))}</div>
      </>}
      {open && <Sheet title={open.name} onClose={() => setOpen(null)}><div className="list">{[...q.data!].filter((x) => x.exercise_id === open.exercise_id).reverse().map((x) => (
        <div key={x.workout_id} className="row justify-between"><span className="text-mute">{dateText(x.date)}</span><span>{setText(x)}</span></div>
      ))}</div></Sheet>}
    </Card>
  )
}
