import { QueryClientProvider } from '@tanstack/react-query'
import type { Session } from '@supabase/supabase-js'
import { StrictMode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { logicalDate } from '@shared/logic'
import { Chat } from './Chat'
import './index.css'
import { configured, message, queryClient, rpc, supabase, useAppQuery, useReview, useToday, refresh } from './lib'
import { PhaseSheet } from './Phase'
import { Progress } from './Progress'
import { starter } from './seed'
import { Settings } from './Settings'
import { Today } from './Today'
import { Train } from './Train'
import { ErrorBox, Icon, Labeled, Skeleton, ToastProvider } from './ui'

const TABS = [['today', 'Today'], ['train', 'Train'], ['progress', 'Progress']] as const
type Tab = (typeof TABS)[number][0]

function SignIn() {
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  return (
    <main className="mx-auto grid min-h-dvh max-w-sm content-center gap-4 p-6">
      <h1 className="text-lg font-semibold">Tracker</h1>
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setError(''); const { error } = await supabase.auth.signInWithPassword({ email, password }); if (error) setError(error.message); setBusy(false) }}>
        <Labeled label="Email"><input className="field" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></Labeled>
        <Labeled label="Password"><input className="field" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Labeled>
        {error && <p role="alert">{error}</p>}
        <button className="btn btn-main w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </main>
  )
}

function Loader() {
  const app = useAppQuery()
  const [error, setError] = useState<unknown>(null)
  const started = useRef(false)
  const fresh = app.data && !app.data.settings
  useEffect(() => {
    if (!fresh || started.current) return
    started.current = true
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata'
    rpc<boolean>('bootstrap', { p: starter(logicalDate(new Date(), timezone, 5)) })
      .then(async (created) => { if (created) await rpc('save_settings', { p: { timezone } }) }).then(() => refresh('app')).catch((e) => { started.current = false; setError(e) })
  }, [fresh, error])
  const failed = error ?? (!app.data && app.error)
  if (failed) return <main className="mx-auto max-w-md p-6"><ErrorBox error={failed} retry={() => { setError(null); void app.refetch() }} /></main>
  if (!app.data?.settings) return <main className="mx-auto max-w-md space-y-4 p-6 pt-20" aria-busy="true"><Skeleton h={360} /><Skeleton h={52} /></main>
  return <Shell stale={!!app.error} />
}

function Shell({ stale }: { stale: boolean }) {
  const today = useToday()
  useReview(today) // written the first time the app is opened in a new week
  const [tab, setTab] = useState<Tab>('today')
  const [date, setDate] = useState(today)
  const [logging, setLogging] = useState<string | null>(null)
  const [open, setOpen] = useState<'chat' | 'settings' | 'phase' | null>(null)
  const [delta, setDelta] = useState<number>()
  const go = (t: Tab, d = today) => { setTab(t); setDate(d); scrollTo(0, 0) }
  const previous = useRef(today)
  useEffect(() => { if (previous.current !== today) { if (date === previous.current) setDate(today); previous.current = today } }, [today])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]') || /input|textarea|select/i.test((e.target as HTMLElement).tagName)) return
      if (e.key === 'n') { e.preventDefault(); setTab('today'); setLogging(tab === 'today' ? date : today) }
      if (e.key === '/') { e.preventDefault(); setOpen('chat') }
    }
    const msg = (e: MessageEvent) => { if (e.data === 'open-today') { setOpen(null); go('today') } }
    addEventListener('keydown', key); navigator.serviceWorker?.addEventListener('message', msg)
    return () => { removeEventListener('keydown', key); navigator.serviceWorker?.removeEventListener('message', msg) }
  }, [today, date, tab])
  const openPhase = (d?: number) => { setDelta(d); setOpen('phase') }
  const nav = (cls: string, icons: boolean) => (
    <nav className={cls} aria-label="Main">{TABS.map(([k, l]) => (
      <button key={k} aria-current={tab === k ? 'page' : undefined} onClick={() => go(k)} className={`flex min-h-12 flex-1 flex-col items-center justify-center gap-0.5 px-4 text-sm ${tab === k ? 'font-semibold text-accent' : 'text-mute'}`}>{icons && <Icon name={k} />}{l}</button>
    ))}</nav>
  )
  return (
    <div className="mx-auto max-w-md px-4 pt-[env(safe-area-inset-top)] pb-[calc(env(safe-area-inset-bottom)+88px)] min-[900px]:max-w-4xl min-[900px]:pb-12">
      <header className="flex h-12 items-center justify-end min-[900px]:h-16">
        {nav('mr-auto -ml-4 hidden min-[900px]:flex', false)}
        <button className="icon-btn" aria-label="Chat" onClick={() => setOpen('chat')}><Icon name="chat" /></button>
        <button className="icon-btn -mr-3" aria-label="Settings" onClick={() => setOpen('settings')}><Icon name="gear" /></button>
      </header>
      {stale && <p className="card mb-3 p-3 text-sm" role="alert">Backend unavailable, check Supabase. Showing the last data loaded.</p>}
      <main>
        {tab === 'today' && <Today date={date} setDate={setDate} openPhase={() => openPhase()} logging={logging} setLogging={setLogging} />}
        {tab === 'train' && <Train />}
        {tab === 'progress' && <Progress openDay={(d) => go('today', d)} openPhase={openPhase} />}
      </main>
      {nav('fixed inset-x-0 bottom-0 z-10 flex border-t border-line bg-card pb-[env(safe-area-inset-bottom)] min-[900px]:hidden', true)}
      {open === 'chat' && <Chat onClose={() => setOpen(null)} />}
      {open === 'settings' && <Settings onClose={() => setOpen(null)} openPhase={() => openPhase()} />}
      {open === 'phase' && <PhaseSheet delta={delta} onClose={() => setOpen(null)} />}
    </div>
  )
}

function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setSession(data.session)).catch((e) => { console.error(message(e)); setSession(null) })
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s)
      if (event === 'SIGNED_OUT') { queryClient.clear(); localStorage.removeItem('chat'); localStorage.removeItem('gym-draft') }
    })
    return () => data.subscription.unsubscribe()
  }, [])
  if (!configured) return <main className="mx-auto max-w-md p-6"><p>VITE_SUPABASE_URL and VITE_SUPABASE_KEY are not set. See the README.</p></main>
  if (session === undefined) return null
  return session ? <Loader key={session.user.id} /> : <SignIn />
}

if ('serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js')
createRoot(document.getElementById('root')!).render(
  <StrictMode><QueryClientProvider client={queryClient}><ToastProvider><App /></ToastProvider></QueryClientProvider></StrictMode>,
)
