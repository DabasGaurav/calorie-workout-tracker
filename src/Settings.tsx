import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { sumItems } from '@shared/logic'
import { MealEditor, type Draft } from './Food'
import { api, message, num, phaseFor, phaseLabel, refresh, rpc, supabase, useApp, useToday, type Settings as S } from './lib'
import { Card, Labeled, NumField, Sheet, useRun, useToast } from './ui'

const ios = /iphone|ipad/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const installed = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0))

async function subscribe() {
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications are blocked. Allow them in your device settings.')
  const reg = await navigator.serviceWorker.ready
  const { key } = await api<{ key: string }>('push_key')
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }))
  const j = sub.toJSON()
  await rpc('save_push', { p: { endpoint: j.endpoint, keys: j.keys, device_label: ios ? 'iPhone' : 'Mac' } })
}

function Reminder() {
  const { settings } = useApp()
  const run = useRun(), toast = useToast()
  const [here, setHere] = useState<boolean | null>(null)
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  useEffect(() => { if (supported) void navigator.serviceWorker.getRegistration().then((r) => r?.pushManager.getSubscription()).then((s) => setHere(!!s)) }, [])
  const save = async (p: Partial<S>) => { await run(() => rpc('save_settings', { p })); refresh('app') }
  return (
    <Card title="Nightly reminder">
      <label className="row justify-between">On<input type="checkbox" className="size-6 accent-accent" checked={settings.reminder_enabled} onChange={(e) => save({ reminder_enabled: e.target.checked })} /></label>
      <label className="row justify-between">Time<input type="time" step={300} className="field !w-auto" defaultValue={settings.reminder_time.slice(0, 5)}
        onBlur={(e) => { const [h, m] = e.target.value.split(':').map(Number); if (Number.isNaN(h)) return; const t = `${String(h).padStart(2, '0')}:${String(Math.floor(m / 5) * 5).padStart(2, '0')}`; e.target.value = t; if (t !== settings.reminder_time.slice(0, 5)) void save({ reminder_time: t }) }} /></label>
      {ios && !installed() ? <p className="text-mute">To get reminders on iPhone: tap Share, then Add to Home Screen. Open Tracker from there and come back to this page.</p>
        : !supported ? <p className="text-mute">This browser can't show reminders.</p>
        : <div className="mt-1 flex flex-wrap gap-2">
            {here ? <><button className="btn btn-line" onClick={async () => { try { await api('test_push', {}, 30); toast({ text: 'Test sent' }) } catch (e) { toast({ text: message(e), bad: true }) } }}>Send test reminder</button>
              <button className="btn btn-text !text-ink" onClick={() => run(async () => { const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); if (s) { await rpc('delete_push', { p_endpoint: s.endpoint }); await s.unsubscribe() } setHere(false) })}>Turn off on this device</button></>
              : <button className="btn btn-soft" onClick={async () => { try { await subscribe(); setHere(true); toast({ text: 'This device will get reminders' }) } catch (e) { toast({ text: message(e), bad: true }) } }}>Allow on this device</button>}
          </div>}
    </Card>
  )
}

export function Settings({ onClose, openPhase }: { onClose: () => void; openPhase: () => void }) {
  const { settings, phases, meals, exercises } = useApp()
  const today = useToday(), run = useRun()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [body, setBody] = useState({ height_cm: settings.height_cm, birth_date: settings.birth_date ?? '', sex: settings.sex ?? '' })
  const usage = useQuery({ queryKey: ['usage'], queryFn: () => rpc<{ calls: number; input_tokens: number; output_tokens: number }>('ai_usage', { since: `${today.slice(0, 7)}-01` }) }).data
  if (draft) return <MealEditor template draft={draft} date={today} onClose={() => setDraft(null)} />
  const archive = (m: (typeof meals)[number], archived: boolean) => run(async () => { await rpc('save_meal', { p: { ...m, archived } }); refresh('app') }, archived ? { text: `Removed ${m.name}`, undo: async () => { await rpc('save_meal', { p: { ...m, archived: false } }); refresh('app') } } : undefined)
  const saveBody = (b: typeof body) => run(async () => { await rpc('save_settings', { p: { height_cm: b.height_cm, birth_date: b.birth_date || null, sex: b.sex || null } }); refresh('app') })
  return (
    <Sheet title="Settings" onClose={onClose}>
      <div className="space-y-4">
        <Card title="Phase"><button className="row w-full justify-between text-left" onClick={openPhase}><span>{phaseLabel(phaseFor(phases, today)!, today)}</span><span className="text-accent">Open</span></button></Card>
        <Reminder />
        <Card title="Body"><div className="grid grid-cols-3 gap-2">
          <Labeled label="Height, cm"><div onBlur={() => { if (body.height_cm !== settings.height_cm && (body.height_cm == null || (body.height_cm >= 100 && body.height_cm <= 250))) void saveBody(body) }}><NumField label="Height" value={body.height_cm} onChange={(v) => setBody({ ...body, height_cm: v })} /></div></Labeled>
          <Labeled label="Birth date"><input type="date" className="field !px-2" max={today} value={body.birth_date} onChange={(e) => setBody({ ...body, birth_date: e.target.value })} onBlur={() => { if (body.birth_date !== (settings.birth_date ?? '')) void saveBody(body) }} /></Labeled>
          <Labeled label="Sex"><select className="field !px-2" value={body.sex} onChange={(e) => { const b = { ...body, sex: e.target.value as 'male' }; setBody(b); void saveBody(b) }}><option value="">-</option><option value="male">Male</option><option value="female">Female</option></select></Labeled>
        </div></Card>
        <Card title="Day"><label className="row justify-between">A new day starts at<select className="field !w-auto" value={settings.day_cutoff_hour} onChange={(e) => run(async () => { await rpc('save_settings', { p: { day_cutoff_hour: Number(e.target.value) } }); refresh('app') })}>{[0, 1, 2, 3, 4, 5, 6, 7, 8].map((h) => <option key={h} value={h}>{h === 0 ? 'midnight' : `${h} am`}</option>)}</select></label></Card>
        <Card title="Saved meals" action={<button className="btn btn-text -my-2 -mr-2 text-sm" onClick={() => setDraft({ title: '', items: [], source: 'manual' })}>New</button>}>
          <div className="list">{meals.filter((m) => !m.archived).map((m) => <div key={m.id} className="row"><button className="min-h-12 min-w-0 flex-1 text-left" onClick={() => setDraft({ title: m.name, items: m.items, source: 'saved', meal: m })}><span className="block truncate">{m.name}</span><span className="block text-sm text-mute">{num(sumItems(m.items).kcal)} kcal · {m.categories.join(', ') || 'any time'}</span></button>
            <button className="btn btn-text !text-ink text-sm" aria-label={`Remove ${m.name}`} onClick={() => archive(m, true)}>Remove</button></div>)}</div>
        </Card>
        <Card title="Exercises">{!exercises.length ? <p className="text-mute">Added when you set up a routine.</p> : <div className="list">{exercises.map((e) => <div key={e.id} className="row gap-2">
          <input className="field !border-0 !px-0" aria-label={`Name of ${e.name}`} defaultValue={e.name} maxLength={80} onBlur={(x) => { const name = x.target.value.trim(); if (name && name !== e.name) void run(async () => { await rpc('save_exercise', { p: { ...e, name } }); refresh('app', 'sets', 'day') }).then((ok) => { if (!ok) x.target.value = e.name }) }} />
          <button className="btn btn-text !text-ink text-sm" onClick={() => run(async () => { await rpc('save_exercise', { p: { ...e, archived: !e.archived } }); refresh('app') })}>{e.archived ? 'Restore' : 'Hide'}</button></div>)}</div>}</Card>
        <Card title="AI use this month"><p>{usage ? `${num(usage.calls)} calls · ${num(usage.input_tokens)} tokens in · ${num(usage.output_tokens)} out` : '…'}</p></Card>
        <button className="btn btn-line w-full" onClick={() => supabase.auth.signOut({ scope: 'local' })}>Sign out</button>
      </div>
    </Sheet>
  )
}
