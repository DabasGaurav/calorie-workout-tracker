import { useEffect, useRef, useState } from 'react'
import { sumItems } from '@shared/logic'
import type { Proposal } from '@shared/schemas'
import { MealEditor } from './Food'
import { activityText, addWater, api, dayName, deleteFood, deleteWater, deleteWorkout, message, newFood, num, refresh, rpc, saveFood, saveWorkout, useToday } from './lib'
import { ActivitySheet } from './Train'
import { Icon, NumField, Sheet, useRun } from './ui'

type Card = Proposal & { id: string; state: 'open' | 'logged' | 'cancelled' }
type Msg = { role: 'user' | 'assistant'; text: string; cards?: Card[] }
const KEY = 'chat'
const load = (day: string): Msg[] => { try { const c = JSON.parse(localStorage.getItem(KEY) ?? ''); return c.day === day ? c.msgs : [] } catch { return [] } }
const store = (day: string, msgs: Msg[]) => { try { localStorage.setItem(KEY, JSON.stringify({ day, msgs })) } catch { /* storage full or off: the chat still works */ } }
const IDEAS = ['What can I eat to hit protein tonight?', 'How was my week so far?', 'Which lifts are stuck?']

export function Chat({ onClose }: { onClose: () => void }) {
  const today = useToday()
  // The conversation lives on this device and starts fresh every day.
  const [msgs, setMsgs] = useState<Msg[]>(() => load(today))
  const [text, setText] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [editing, setEditing] = useState<Card | null>(null)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { store(today, msgs); end.current?.scrollIntoView({ block: 'end' }) }, [msgs, busy, today])

  async function ask(history: Msg[]) {
    setMsgs(history); setBusy(true); setError('')
    try {
      // Tell the model what became of its cards, so it never assumes something was saved.
      const messages = history.map((m) => ({ role: m.role, text: m.text + (m.cards?.length ? `\n[Cards: ${m.cards.map((c) => `${c.type} ${c.state === 'open' ? 'not logged' : c.state}`).join(', ')}]` : '') }))
      const r = await api<{ text: string; proposals: Proposal[] }>('chat', { messages }, 100)
      const next: Msg[] = [...history, { role: 'assistant', text: r.text, cards: r.proposals.map((p) => ({ ...p, id: crypto.randomUUID(), state: 'open' as const })) }]
      store(today, next) // kept even if the chat was closed while waiting
      setMsgs(next)
    } catch (e) { setError(message(e)) }
    setBusy(false)
  }
  const send = (t: string) => { if (t.trim() && !busy) { setText(''); void ask([...msgs, { role: 'user', text: t.trim() }]) } }
  const update = (id: string, p: Partial<Card>) => setMsgs((ms) => ms.map((m) => ({ ...m, cards: m.cards?.map((c) => (c.id === id ? ({ ...c, ...p } as Card) : c)) })))

  if (editing?.type === 'food') return <MealEditor draft={{ title: editing.data.title, items: editing.data.items, source: 'chat' }} date={editing.data.logical_date} onClose={() => setEditing(null)} onSaved={() => update(editing.id, { state: 'logged' })} />
  if (editing?.type === 'activity') return <ActivitySheet draft={{ ...editing.data, date: editing.data.logical_date, ready: true }} onClose={() => setEditing(null)} onSaved={() => update(editing.id, { state: 'logged' })} />

  return (
    <Sheet title="Ask about your data" onClose={onClose} footer={
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); send(text) }}>
        <input className="field" data-focus enterKeyHint="send" aria-label="Message" placeholder="Ask, or say what to log" maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
        <button className="btn btn-main !w-11 flex-none !px-0" aria-label="Send" disabled={busy || !text.trim()}><Icon name="send" /></button>
      </form>}>
      {!msgs.length && <div className="space-y-2">{IDEAS.map((i) => <button key={i} className="btn btn-line w-full !justify-start text-left" onClick={() => send(i)}>{i}</button>)}</div>}
      <div className="space-y-3" aria-live="polite">
        {msgs.map((m, n) => (
          <div key={n} className={m.role === 'user' ? 'ml-10 text-right' : ''}>
            <p className={`whitespace-pre-wrap ${m.role === 'user' ? 'inline-block rounded-2xl bg-tint px-4 py-2 text-left' : ''}`}>{m.text}</p>
            {m.cards?.map((c) => <ProposalCard key={c.id} card={c} edit={() => setEditing(c)} update={(p) => update(c.id, p)} />)}
          </div>
        ))}
        {busy && <p className="text-mute">Checking your log…</p>}
        {error && <div role="alert"><p>{error}</p><button className="btn btn-line mt-2" onClick={() => ask(msgs)}>Try again</button></div>}
      </div>
      <div ref={end} />
    </Sheet>
  )
}

function ProposalCard({ card, edit, update }: { card: Card; edit: () => void; update: (p: Partial<Card>) => void }) {
  const today = useToday(), run = useRun()
  const [busy, setBusy] = useState(false)
  const id = useRef(crypto.randomUUID()).current
  const simple = card.type === 'water' || card.type === 'weigh_in'
  const amount = card.type === 'water' ? card.data.ml : card.type === 'weigh_in' ? card.data.weight_kg : null
  const [value, setValue] = useState<number | null>(amount), [open, setOpen] = useState(false)
  const reopen = () => update({ state: 'open' })

  async function log() {
    setBusy(true)
    let save: () => Promise<unknown>, undo: (() => Promise<unknown>) | undefined
    if (card.type === 'food') { const f = newFood(card.data.logical_date, card.data.title, card.data.items, 'chat', null, id); save = () => saveFood(f); undo = () => deleteFood(f).then(reopen) }
    else if (card.type === 'activity') { save = () => saveWorkout({ ...card.data, id, routine_session_id: null, notes: null, sets: [] }); undo = () => deleteWorkout(id).then(reopen) }
    else if (card.type === 'water') { const d = card.data.logical_date; save = () => addWater(d, Math.round(value!), id); undo = () => deleteWater(d, id).then(reopen) }
    else { const d = card.data.logical_date; save = async () => { await rpc('save_weigh_in', { d, kg: value }); refresh('body') } }
    if (await run(save, { text: 'Logged', undo })) update({ state: 'logged' })
    setBusy(false)
  }
  const total = card.type === 'food' ? sumItems(card.data.items) : null
  return (
    <div className="card mt-2 p-3" data-testid="proposal">
      <div className="flex justify-between gap-3"><b className="font-medium">{card.type === 'water' ? 'Water' : card.type === 'weigh_in' ? 'Weigh-in' : card.data.title}</b><span className="flex-none text-sm text-mute">{dayName(card.data.logical_date, today)}</span></div>
      {card.type === 'food' && <p className="text-sm text-mute">{card.data.items.map((i) => `${num(i.qty, 1)} ${i.unit} ${i.name}`).join(', ')}<br />{num(total!.kcal)} kcal · P {num(total!.protein_g)} · C {num(total!.carbs_g)} · F {num(total!.fat_g)}</p>}
      {card.type === 'activity' && <p className="text-sm text-mute">{activityText(card.data)}</p>}
      {simple && (open ? <div className="mt-2 w-32"><NumField label="Amount" value={value} onChange={setValue} /></div> : <p className="text-sm text-mute">{num(value ?? 0, 1)} {card.type === 'water' ? 'ml' : 'kg'}</p>)}
      {card.state === 'open' ? <div className="mt-3 flex gap-2">
        <button className="btn btn-main flex-1" disabled={busy || (simple && !value)} onClick={log}>Log</button>
        <button className="btn btn-line flex-1" onClick={() => (simple ? setOpen(true) : edit())}>Edit</button>
        <button className="btn btn-text !text-ink" onClick={() => update({ state: 'cancelled' })}>Cancel</button>
      </div> : <p className="mt-2 text-sm text-mute">{card.state === 'logged' ? 'Logged' : 'Cancelled'}</p>}
    </div>
  )
}
