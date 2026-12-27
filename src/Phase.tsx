import { useState } from 'react'
import { ageOn, suggestTargets, type Phase, type PhaseType } from '@shared/logic'
import { addDays, dateText, num, phaseFor, refresh, rpc, useApp, useBody, useToday } from './lib'
import { Chips, Labeled, NumField, Sheet, useRun } from './ui'

const TYPES: [PhaseType, string][] = [['cut', 'Cut'], ['build', 'Build'], ['maintain', 'Maintain'], ['custom', 'Custom']]
type Targets = Pick<Phase, 'kcal' | 'protein_g' | 'carbs_g' | 'fat_g' | 'fibre_g' | 'water_ml'>
const FIELDS: [keyof Targets, string][] = [['kcal', 'Calories'], ['protein_g', 'Protein, g'], ['carbs_g', 'Carbs, g'], ['fat_g', 'Fat, g'], ['fibre_g', 'Fibre, g'], ['water_ml', 'Water, ml']]
const ACTIVITY: [string, string][] = [['1.2', 'Mostly sitting'], ['1.375', '1 to 3 sessions a week'], ['1.55', '3 to 5 sessions a week'], ['1.725', '6 to 7 sessions a week'], ['1.9', 'Twice a day']]

export function PhaseSheet({ onClose, delta }: { onClose: () => void; delta?: number }) {
  const { phases, settings } = useApp()
  const today = useToday(), run = useRun()
  const now = phaseFor(phases, today)!
  const weighIns = useBody(addDays(today, -120)).data
  const [mode, setMode] = useState<'view' | 'edit' | 'new'>(delta ? 'edit' : 'view')
  const [name, setName] = useState(now.name), [type, setType] = useState<PhaseType>(now.type), [end, setEnd] = useState(now.end_date ?? '')
  const pick = (p: Targets): Record<keyof Targets, number | null> => ({ kcal: p.kcal, protein_g: p.protein_g, carbs_g: p.carbs_g, fat_g: p.fat_g, fibre_g: p.fibre_g, water_ml: p.water_ml })
  const [t, setT] = useState(() => { const x = pick(now); return delta ? { ...x, kcal: now.kcal + delta, carbs_g: Math.max(0, Math.round(now.carbs_g + delta / 4)) } : x })
  const [b, setB] = useState({ weight: null as number | null, height: settings.height_cm, birth: settings.birth_date ?? '', sex: settings.sex ?? '', activity: String(settings.activity_level) })
  const weight = b.weight ?? weighIns?.at(-1)?.weight_kg ?? null
  const suggest = (ty: PhaseType) => (weight && b.height && b.birth && b.sex ? suggestTargets(ty, { weight_kg: weight, height_cm: b.height, age: ageOn(b.birth, today), sex: b.sex as 'male', activity: Number(b.activity) }) : null)
  const s = suggest(type)
  const ready = FIELDS.every(([k]) => t[k] != null) && !!t.kcal
  const past = [...phases].reverse()

  async function save() {
    const editing = mode === 'edit'
    // Changing targets starts a new row today, so earlier days keep the targets they had.
    const p = { ...t, name: name.trim() || TYPES.find(([k]) => k === type)![1], type, start_date: today, end_date: end || null, series_start: editing ? now.series_start : today }
    const ok = await run(async () => {
      if (mode === 'new' && s) {
        await rpc('save_settings', { p: { height_cm: b.height, birth_date: b.birth, sex: b.sex, activity_level: Number(b.activity) } })
        if (b.weight) await rpc('save_weigh_in', { d: today, kg: b.weight })
      }
      await rpc('save_phase', { p })
    }, { text: editing ? 'Targets changed from today' : `${p.name} started` })
    refresh('app', 'body')
    if (ok) onClose()
  }

  if (mode === 'view') return (
    <Sheet title={now.name} onClose={onClose} footer={<div className="flex gap-2"><button className="btn btn-line flex-1" onClick={() => setMode('edit')}>Change targets</button><button className="btn btn-main flex-1" onClick={() => { setMode('new'); setName(''); setEnd('') }}>New phase</button></div>}>
      <p className="mb-3 text-mute">{TYPES.find(([k]) => k === now.type)![1]}, since {dateText(now.series_start)}{now.end_date && `, until ${dateText(now.end_date)}`}</p>
      {now.end_date && now.end_date < today && <p className="mb-3">This phase has reached its end date. Start a new one when you're ready.</p>}
      <div className="card list px-4">{FIELDS.map(([k, l]) => <div key={k} className="row justify-between"><span>{l}</span><b className="font-semibold">{num(now[k])}</b></div>)}</div>
      {past.length > 1 && <><h3 className="mt-5 text-sm font-medium text-mute">History</h3><div className="list">{past.slice(1).map((p) => <div key={p.start_date} className="row justify-between"><span>{p.name}<span className="block text-sm text-mute">from {dateText(p.start_date, { day: 'numeric', month: 'short', year: 'numeric' })}</span></span><span className="text-sm text-mute">{num(p.kcal)} kcal · {num(p.protein_g)} g protein</span></div>)}</div></>}
    </Sheet>
  )
  return (
    <Sheet title={mode === 'edit' ? 'Change targets' : 'New phase'} onClose={onClose} footer={<button className="btn btn-main w-full" disabled={!ready} onClick={save}>{mode === 'edit' ? 'Save from today' : 'Start today'}</button>}>
      <div className="space-y-4">
        <Chips label="Phase type" options={TYPES} value={type} onChange={(ty) => { setType(ty); const x = mode === 'new' && suggest(ty); if (x) setT(pick(x)) }} />
        <div className="grid grid-cols-2 gap-3">
          <Labeled label="Name"><input className="field" value={name} maxLength={60} placeholder={TYPES.find(([k]) => k === type)![1]} onChange={(e) => setName(e.target.value)} /></Labeled>
          <Labeled label="Until (optional)"><input type="date" className="field" min={today} value={end} onChange={(e) => setEnd(e.target.value)} /></Labeled>
        </div>
        {mode === 'new' && <details className="card px-4" open={!s}><summary className="row cursor-pointer">Body details, for suggestions</summary>
          <div className="grid grid-cols-2 gap-3 pb-4">
            <Labeled label="Weight, kg"><NumField label="Weight" value={weight} onChange={(v) => setB({ ...b, weight: v })} /></Labeled>
            <Labeled label="Height, cm"><NumField label="Height" value={b.height} onChange={(v) => setB({ ...b, height: v })} /></Labeled>
            <Labeled label="Birth date"><input type="date" className="field" max={today} value={b.birth} onChange={(e) => setB({ ...b, birth: e.target.value })} /></Labeled>
            <Labeled label="Sex"><select className="field" value={b.sex} onChange={(e) => setB({ ...b, sex: e.target.value as 'male' })}><option value="">Choose</option><option value="male">Male</option><option value="female">Female</option></select></Labeled>
            <div className="col-span-2"><Labeled label="Activity"><select className="field" value={b.activity} onChange={(e) => setB({ ...b, activity: e.target.value })}>{ACTIVITY.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Labeled></div>
          </div></details>}
        {mode === 'new' && s && <button className="btn btn-soft w-full" onClick={() => setT(pick(s))}>Use suggestion: {num(s.kcal)} kcal, {s.protein_g} g protein</button>}
        <div className="grid grid-cols-3 gap-3">{FIELDS.map(([k, l]) => <Labeled key={k} label={l}><NumField label={l} int value={t[k]} onChange={(v) => setT({ ...t, [k]: v })} /></Labeled>)}</div>
        {s && t.kcal != null && t.kcal < s.bmr && <p role="alert">This is below what your body uses at rest, about {num(s.bmr)} kcal. That's hard to sustain.</p>}
        <p className="text-sm text-mute">Suggestions are estimates. Earlier days keep the targets they had.</p>
      </div>
    </Sheet>
  )
}
