import { useQuery } from '@tanstack/react-query'
import { useMemo, useRef, useState } from 'react'
import { localHour, mealSlot, scaleItem, sumItems, type Item } from '@shared/logic'
import type { FoodEstimate } from '@shared/schemas'
import { api, dayName, deleteFood, message, newFood, num, refresh, rpc, saveFood, useApp, useToday, type FoodLog, type Meal } from './lib'
import { Icon, Labeled, NumField, Sheet, Stepper, useRun, useToast } from './ui'

const BLANK: Item = { name: '', qty: 1, unit: 'serving', kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fibre_g: 0 }
const HALVES = /katori|plate|serving|bowl|scoop|tbsp|tsp|handful|cup/i
const qtyStep = (unit: string) => (/^g|gram/i.test(unit) ? 10 : /ml/i.test(unit) ? 50 : HALVES.test(unit) ? 0.5 : 1)
const macros = (i: Item) => `${num(i.kcal)} kcal · ${num(i.protein_g)} g protein`

// Quantities always scale from the line as it was first shown, so repeated taps don't add rounding errors.
type Row = { key: string; base: Item; item: Item }
const toRow = (item: Item): Row => ({ key: crypto.randomUUID(), base: item, item })

export type Draft = { title: string; items: Item[]; source: FoodLog['source']; meal?: Meal; assumptions?: string[]; log?: FoodLog }

/** Used for changing a saved meal, confirming an AI estimate, editing an entry and editing the saved meal itself. */
export function MealEditor({ draft, date, onClose, onBack, onSaved, template }: {
  draft: Draft; date: string; onClose: () => void; onBack?: () => void; onSaved?: (f: FoodLog) => void; template?: boolean
}) {
  const [title, setTitle] = useState(draft.title)
  const [rows, setRows] = useState<Row[]>(() => draft.items.map(toRow))
  const [open, setOpen] = useState<string | null>(draft.items.length === 1 && draft.items[0].kcal === 0 ? rows[0].key : null)
  const [picking, setPicking] = useState<number | 'end' | null>(null)
  const [cats, setCats] = useState(draft.meal?.categories ?? [])
  const [busy, setBusy] = useState(false)
  const run = useRun(), toast = useToast(), today = useToday()

  const items = rows.map((r) => ({ ...r.item, name: r.item.name.trim() || 'Item' }))
  const total = sumItems(items)
  const valid = rows.length > 0 && rows.every((r) => r.item.qty > 0)
  const name = (title.trim() || items.map((i) => i.name).slice(0, 3).join(', ')).slice(0, 80)
  // One id per editor: if a reply is lost and Log is tapped again, the same entry is saved, not a second one.
  const id = useRef(crypto.randomUUID())

  const set = (key: string, f: (r: Row) => Row) => setRows((rs) => rs.map((r) => (r.key === key ? f(r) : r)))
  const setField = (key: string, p: Partial<Item>) => set(key, (r) => { const item = { ...r.item, ...p }; return { ...r, item, base: item } })

  async function submit() {
    setBusy(true)
    if (template) {
      const ok = await run(() => rpc('save_meal', { p: { ...(draft.meal ?? { id: crypto.randomUUID() }), name, categories: cats, items } }), { text: 'Meal saved' })
      refresh('app')
      if (ok) onClose()
    } else {
      const f: FoodLog = draft.log ? { ...draft.log, title: name, items } : newFood(date, name, items, draft.source, draft.meal?.id ?? null, id.current)
      const ok = await run(() => saveFood(f), draft.log ? { text: 'Changed', undo: () => saveFood(draft.log!) } : { text: `Logged ${num(total.kcal)} kcal`, undo: () => deleteFood(f) })
      if (ok) { onSaved?.(f); onClose() }
    }
    setBusy(false)
  }
  async function saveTemplate(meal?: Meal) {
    const p = meal ? { ...meal, items } : { id: crypto.randomUUID(), name, categories: [mealSlot(new Date().getHours())], items }
    if (await run(() => rpc('save_meal', { p }))) { refresh('app'); toast({ text: meal ? `Updated ${meal.name}` : `Saved "${name}" as a meal` }) }
  }

  if (picking !== null) return (
    <ItemPicker onClose={() => setPicking(null)} swap={picking !== 'end'} onPick={(picked) => {
      const added = picked.map(toRow)
      setRows((rs) => (picking === 'end' ? [...rs, ...added] : [...rs.slice(0, picking), ...added, ...rs.slice(picking + 1)]))
      setOpen(added.length === 1 && added[0].item.kcal === 0 ? added[0].key : null)
      setPicking(null)
    }} />
  )

  return (
    <Sheet title={template ? 'Edit saved meal' : draft.log ? 'Edit entry' : `Log for ${dayName(date, today).toLowerCase()}`} onClose={onClose}
      left={onBack && <button className="icon-btn -ml-3" aria-label="Back" onClick={onBack}><Icon name="left" /></button>}
      footer={<>
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <span><b className="text-lg">{num(total.kcal)}</b> kcal</span>
          <span className="text-sm text-mute">P {num(total.protein_g)} · C {num(total.carbs_g)} · F {num(total.fat_g)} · Fibre {num(total.fibre_g)} g</span>
        </div>
        <button className="btn btn-main w-full" disabled={!valid || busy} onClick={submit}>{template || draft.log ? 'Save' : 'Log'}</button>
      </>}>
      <input className="field mb-3 font-medium" aria-label="Meal name" placeholder="Meal name" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
      {!!draft.assumptions?.length && <p className="mb-3 text-sm text-mute">Estimate, assuming {draft.assumptions.map((a) => a.replace(/\.$/, '')).join('; ')}.</p>}

      <div className="card list px-3">
        {rows.map((r, n) => {
          const step = qtyStep(r.item.unit)
          return (
            <div key={r.key} className="py-2">
              <div className="flex items-center gap-2">
                <button className="min-h-11 min-w-0 flex-1 text-left" aria-expanded={open === r.key} onClick={() => setOpen(open === r.key ? null : r.key)}>
                  <span className="block truncate">{r.item.name || 'New item'}</span>
                  <span className="block text-sm text-mute">{macros(r.item)}</span>
                </button>
                <Stepper label={`${r.item.name || 'item'} quantity`} value={r.item.qty || null} step={step} min={step}
                  onChange={(q) => set(r.key, (x) => ({ ...x, item: q ? scaleItem(x.base, q) : { ...x.item, qty: 0 } }))} />
              </div>
              <div className="flex items-center justify-between text-sm text-mute">
                <span>{r.item.unit}</span>
                {open !== r.key && <button className="min-h-8 px-2 text-accent" onClick={() => setOpen(r.key)} aria-label={`Swap, remove or correct ${r.item.name}`}>Change</button>}
              </div>
              {open === r.key && (
                <div className="mt-1 mb-2 rounded-xl bg-bg p-3">
                  <div className="mb-3 flex gap-2">
                    <button className="btn btn-line flex-1" onClick={() => setPicking(n)}>Swap</button>
                    <button className="btn btn-line flex-1" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>Remove</button>
                  </div>
                  <div className="grid grid-cols-[1fr_96px] gap-2">
                    <Labeled label="Name"><input className="field" value={r.item.name} maxLength={80} onChange={(e) => setField(r.key, { name: e.target.value })} /></Labeled>
                    <Labeled label="Unit"><input className="field" value={r.item.unit} maxLength={20} onChange={(e) => setField(r.key, { unit: e.target.value })} /></Labeled>
                  </div>
                  <div className="mt-2 grid grid-cols-5 gap-1.5">
                    {([['kcal', 'kcal'], ['protein_g', 'Protein'], ['carbs_g', 'Carbs'], ['fat_g', 'Fat'], ['fibre_g', 'Fibre']] as const).map(([k, l]) => (
                      <Labeled key={k} label={l}><NumField label={l} className="!px-1" value={r.item[k]} onChange={(v) => setField(r.key, { [k]: v ?? 0 })} /></Labeled>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )
        })}
        <button className="btn btn-text -ml-2" onClick={() => setPicking('end')}><Icon name="plus" size={16} />Add item</button>
      </div>

      {template ? (
        <fieldset className="mt-4"><legend className="mb-2 text-sm text-mute">Show at</legend>
          <div className="flex flex-wrap gap-2">{['breakfast', 'lunch', 'snack', 'dinner', 'bedtime', 'add-on'].map((c) => (
            <button key={c} aria-pressed={cats.includes(c)} className={`btn capitalize ${cats.includes(c) ? 'btn-main' : 'btn-line'}`} onClick={() => setCats(cats.includes(c) ? cats.filter((x) => x !== c) : [...cats, c])}>{c}</button>
          ))}</div>
        </fieldset>
      ) : (
        <div className="mt-2 flex flex-wrap">
          {draft.meal && <button className="btn btn-text" disabled={!valid} onClick={() => saveTemplate(draft.meal)}>Update saved meal</button>}
          <button className="btn btn-text" disabled={!valid} onClick={() => saveTemplate()}>Save as new meal</button>
          {draft.log && <button className="btn btn-text ml-auto !text-ink" onClick={async () => { const f = draft.log!; if (await run(() => deleteFood(f), { text: 'Deleted', undo: () => saveFood(f) })) onClose() }}>Delete</button>}
        </div>
      )}
    </Sheet>
  )
}

function useKnownItems(): Item[] {
  const { meals } = useApp()
  const recent = useQuery({ queryKey: ['recent'], queryFn: () => rpc<Item[]>('get_recent_items') }).data
  return useMemo(() => {
    const m = new Map<string, Item>()
    const active = meals.filter((x) => !x.archived)
    for (const i of [...active.filter((x) => x.categories.includes('add-on')).flatMap((x) => x.items), ...(recent ?? []), ...active.flatMap((x) => x.items)]) {
      const k = `${i.name}|${i.unit}`.toLowerCase()
      if (!m.has(k)) m.set(k, i)
    }
    return [...m.values()]
  }, [meals, recent])
}

function ItemPicker({ onPick, onClose, swap }: { onPick: (i: Item[]) => void; onClose: () => void; swap: boolean }) {
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const known = useKnownItems()
  const list = known.filter((i) => i.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 40)
  async function estimate() {
    setBusy(true); setError('')
    try { onPick((await api<FoodEstimate>('food', { text: q })).items) } catch (e) { setError(message(e)); setBusy(false) }
  }
  return (
    <Sheet title={swap ? 'Swap for' : 'Add item'} onClose={onClose} left={<button className="icon-btn -ml-3" aria-label="Back" onClick={onClose}><Icon name="left" /></button>}>
      <input className="field" data-focus placeholder="Search, or type something new" aria-label="Item" value={q} onChange={(e) => setQ(e.target.value)} />
      {error && <p className="mt-2" role="alert">{error}</p>}
      {q.trim() && <div className="mt-2 flex gap-2">
        <button className="btn btn-soft flex-1" disabled={busy} onClick={estimate}>{busy ? 'Estimating…' : 'Estimate'}</button>
        <button className="btn btn-line flex-1" onClick={() => onPick([{ ...BLANK, name: q.trim() }])}>Enter manually</button>
      </div>}
      <div className="list mt-2">
        {list.map((i) => (
          <button key={i.name + i.unit} className="row w-full justify-between gap-3 text-left" onClick={() => onPick([i])}>
            <span className="min-w-0 truncate">{i.name} <span className="text-mute">{num(i.qty, 1)} {i.unit}</span></span><span className="flex-none text-sm text-mute">{num(i.kcal)} kcal</span>
          </button>
        ))}
      </div>
    </Sheet>
  )
}

export function LogFoodSheet({ date, onClose }: { date: string; onClose: () => void }) {
  const { meals, settings } = useApp()
  const today = useToday()
  const [text, setText] = useState('')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = useRun()

  const sorted = useMemo(() => {
    const slot = mealSlot(localHour(new Date(), settings.timezone))
    const rank = (m: Meal) => (m.categories.includes(slot) ? 0 : m.categories.includes('add-on') ? 2 : 1)
    return meals.filter((m) => !m.archived).sort((a, b) => rank(a) - rank(b) || (b.last_used_at ?? '').localeCompare(a.last_used_at ?? '') || a.sort_order - b.sort_order)
  }, [meals, settings.timezone])
  const words = text.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2)
  const list = words.length ? sorted.filter((m) => { const hay = [m.name, ...m.items.map((i) => i.name)].join(' ').toLowerCase(); return words.some((w) => hay.includes(w)) }) : sorted

  async function log(m: Meal) {
    const f = newFood(date, m.name, m.items, 'saved', m.id)
    onClose()
    await run(() => saveFood(f), { text: `Logged ${m.name}`, undo: () => deleteFood(f) })
  }
  async function estimate() {
    if (!text.trim() || busy) return
    setBusy(true); setError('')
    try { const e = await api<FoodEstimate>('food', { text }); setDraft({ title: e.title, items: e.items, source: 'ai', assumptions: e.assumptions }) }
    catch (e) { setError(message(e)) }
    setBusy(false)
  }
  if (draft) return <MealEditor key="edit" draft={draft} date={date} onClose={onClose} onBack={() => setDraft(null)} />
  return (
    <Sheet key="list" title={`Log food · ${dayName(date, today)}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void estimate() }}>
        <input className="field" data-focus enterKeyHint="go" placeholder="What did you eat?" aria-label="What did you eat?" value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} />
        {error && <p className="mt-2" role="alert">{error}</p>}
        {text.trim() && <div className="mt-2 flex gap-2">
          <button className="btn btn-soft flex-1" disabled={busy}>{busy ? 'Estimating…' : error ? 'Try again' : 'Estimate'}</button>
          <button type="button" className="btn btn-line flex-1" onClick={() => setDraft({ title: text.trim().slice(0, 80), items: [{ ...BLANK, name: text.trim().slice(0, 80) }], source: 'manual' })}>Enter manually</button>
        </div>}
      </form>
      <h3 className="mt-5 mb-1 text-sm font-medium text-mute">{words.length ? 'Matching meals' : 'Your meals, one tap to log'}</h3>
      {list.length === 0 && <p className="py-2 text-mute">{words.length ? 'No saved meal matches. Tap Estimate.' : 'No saved meals yet. Log something and save it as a meal.'}</p>}
      <div className="list">
        {list.map((m) => { const t = sumItems(m.items); return (
          <div key={m.id} className="row">
            <button className="min-h-14 min-w-0 flex-1 text-left" onClick={() => log(m)}>
              <span className="block truncate">{m.name}</span><span className="block text-sm text-mute">{num(t.kcal)} kcal · {num(t.protein_g)} g protein</span>
            </button>
            <button className="icon-btn" aria-label={`Change ${m.name} before logging`} onClick={() => setDraft({ title: m.name, items: m.items, source: 'saved', meal: m })}><Icon name="edit" /></button>
          </div>
        ) })}
      </div>
    </Sheet>
  )
}
