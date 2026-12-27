import { useState } from 'react'
import { addDays, setText, sumItems } from '@shared/logic'
import { LogFoodSheet, MealEditor, type Draft } from './Food'
import { activityText, addWater, dayName, deleteWater, num, phaseFor, phaseLabel, useApp, useDay, useToday } from './lib'
import { Bar, Card, Empty, ErrorBox, Icon, Ring, Skeleton, useRun } from './ui'

export function Today({ date, setDate, openPhase, logging, setLogging }: {
  date: string; setDate: (d: string) => void; openPhase: () => void; logging: string | null; setLogging: (d: string | null) => void
}) {
  const { phases, settings } = useApp()
  const today = useToday(), run = useRun()
  const day = useDay(date), yesterday = useDay(addDays(today, -1))
  const [draft, setDraft] = useState<Draft | null>(null)
  const [dismissed, setDismissed] = useState(() => localStorage.getItem('catch-up') === today)
  const p = phaseFor(phases, date)!
  const d = day.data
  const t = sumItems(d?.food.flatMap((f) => f.items) ?? [])
  const left = Math.round(p.kcal - t.kcal)
  const water = d?.water.reduce((s, w) => s + w.ml, 0) ?? 0
  // Only offer a catch-up once there is some history to have a gap in.
  const gap = date === today && !dismissed && yesterday.data?.food.length === 0 && phases[0].start_date < today

  return (
    <div className="grid gap-4 min-[900px]:grid-cols-2 min-[900px]:items-start">
      <div className="space-y-3">
        <div className="flex items-center">
          <button className="icon-btn -ml-3" aria-label="Previous day" onClick={() => setDate(addDays(date, -1))}><Icon name="left" /></button>
          <h1 className="text-lg font-semibold">{dayName(date, today)}</h1>
          {date < today && <button className="icon-btn" aria-label="Next day" onClick={() => setDate(addDays(date, 1))}><Icon name="right" /></button>}
          <button className="ml-auto min-h-11 truncate pl-3 text-sm text-mute" onClick={openPhase}>{phaseLabel(p, date)}</button>
        </div>
        {day.error && !d ? <ErrorBox error={day.error} retry={() => day.refetch()} /> : !d ? <Skeleton h={420} /> : (
          <Card>
            <Ring value={t.kcal} max={p.kcal}>
              <div className="text-num leading-none font-semibold tracking-tight" data-testid="kcal-left">{num(Math.abs(left))}</div>
              <div className="mt-1">{left >= 0 ? 'kcal left' : 'kcal over'}</div>
            </Ring>
            <p className="mt-2 text-center text-sm text-mute">{num(t.kcal)} of {num(p.kcal)} eaten</p>
            <div className="mt-4 grid grid-cols-3 gap-4">
              {([['Protein', t.protein_g, p.protein_g, 'protein'], ['Carbs', t.carbs_g, p.carbs_g, 'carbs'], ['Fat', t.fat_g, p.fat_g, 'fat']] as const).map(([n, v, m, c]) => (
                <div key={n}><div className="mb-1.5 text-sm text-mute">{n}</div><Bar value={v} max={m} color={c} />
                  <div className="mt-1.5"><b className="font-semibold">{num(Math.abs(m - v))}</b> <span className="text-sm text-mute">g {v > m + 0.5 ? 'over' : 'left'}</span></div></div>
              ))}
            </div>
            <div className="mt-4 grid grid-cols-[1fr_2fr] items-end gap-4 border-t border-line pt-3">
              <div><div className="text-sm text-mute">Fibre</div><div><b className="font-semibold">{num(Math.max(0, p.fibre_g - t.fibre_g))}</b> <span className="text-sm text-mute">g left</span></div></div>
              <div className="flex items-end justify-between gap-2">
                <div><div className="text-sm text-mute">Water</div><div><b className="font-semibold" data-testid="water-left">{(Math.max(0, p.water_ml - water) / 1000).toFixed(2).replace(/0$/, '')}</b> <span className="text-sm text-mute">L left</span></div></div>
                <div className="flex gap-1.5">
                  {settings.water_quick_ml.map((ml) => (
                    <button key={ml} className="min-h-11 rounded-xl border border-line px-2.5 text-sm" aria-label={`Add ${ml} ml water`}
                      onClick={() => { const id = crypto.randomUUID(); void run(() => addWater(date, ml, id), { text: `${ml} ml water`, undo: () => deleteWater(date, id) }) }}>+{ml}</button>
                  ))}
                </div>
              </div>
            </div>
          </Card>
        )}
        <button className="btn btn-main min-h-13 w-full" onClick={() => setLogging(date)}>Log food</button>
        {gap && (
          <div className="flex items-center text-mute">
            <button className="min-h-11 flex-1 text-left" onClick={() => setLogging(addDays(today, -1))}>Yesterday is empty. <span className="text-accent">Fill it in?</span></button>
            <button className="icon-btn" aria-label="Dismiss" onClick={() => { localStorage.setItem('catch-up', today); setDismissed(true) }}><Icon name="close" size={16} /></button>
          </div>
        )}
      </div>

      <div className="space-y-4 min-[900px]:pt-14">
        {d && <Card title="Food">
          {d.food.length === 0 ? <Empty text="Nothing logged." /> : (
            <div className="list">{d.food.map((f) => { const s = sumItems(f.items); return (
              <button key={f.id} className="row w-full justify-between gap-3 py-1.5 text-left" onClick={() => setDraft({ title: f.title, items: f.items, source: f.source, log: f })}>
                <span className="min-w-0"><span className="block truncate">{f.title}</span><span className="block text-sm text-mute">{num(s.protein_g)} g protein</span></span>
                <span className="flex-none">{num(s.kcal)}<span className="text-sm text-mute"> kcal</span></span>
              </button>
            ) })}</div>
          )}
        </Card>}
        {!!d?.workouts.length && <Card title="Workout">
          <div className="list">{d.workouts.map((w) => (
            <div key={w.id} className="py-2"><div>{w.title}</div>
              <div className="text-sm text-mute">{w.kind === 'gym' ? w.sets.map((s) => `${s.name} ${setText(s)}`).join(' · ') || 'No sets' : activityText(w)}</div></div>
          ))}</div>
        </Card>}
      </div>
      {logging && <LogFoodSheet date={logging} onClose={() => setLogging(null)} />}
      {draft && <MealEditor draft={draft} date={date} onClose={() => setDraft(null)} />}
    </div>
  )
}
