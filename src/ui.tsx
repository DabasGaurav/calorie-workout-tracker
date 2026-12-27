import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { message } from './lib'

// ---------------------------------------------------------------- icons

const PATHS = {
  close: 'M6 6l12 12M18 6L6 18', left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14',
  edit: 'M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4', chat: 'M4 5h16v11H9l-5 4V5z', drop: 'M12 3.5c3.5 4.2 5.5 7 5.5 9.8a5.5 5.5 0 0 1-11 0c0-2.8 2-5.6 5.5-9.8z',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5', up: 'M12 19V5M6 11l6-6 6 6', down: 'M12 5v14M6 13l6 6 6-6', flat: 'M5 12h14',
  send: 'M12 20V5M6 11l6-6 6 6', today: 'M12 4a8 8 0 1 0 8 8', train: 'M4 9v6M7 6.5v11M17 6.5v11M20 9v6M7 12h10', progress: 'M4 19h16M7 15l4-5 3 3 5-7',
} as const
export const Icon = ({ name, size = 20 }: { name: keyof typeof PATHS; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
)

// ---------------------------------------------------------------- toast

type Toast = { text: string; undo?: () => Promise<unknown> | void; bad?: boolean }
const ToastContext = createContext<(t: Toast) => void>(() => {})
export const useToast = () => useContext(ToastContext)

/** Runs a save and shows the reason if it fails. */
export function useRun() {
  const toast = useToast()
  return useCallback(async (f: () => Promise<unknown>, done?: Toast): Promise<boolean> => {
    try { await f(); if (done) toast(done); return true } catch (e) { toast({ text: `Not saved. ${message(e)}`, bad: true }); return false }
  }, [toast])
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<(Toast & { key: number }) | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const show = useCallback((t: Toast) => setToast({ ...t, key: Date.now() }), [])
  useEffect(() => {
    if (!toast) return
    // A popover sits in the top layer, so it stays visible above an open sheet.
    const el = ref.current
    el?.hidePopover?.(); el?.showPopover?.()
    const t = setTimeout(() => setToast(null), 5000)
    return () => clearTimeout(t)
  }, [toast])
  return (
    <ToastContext.Provider value={show}>
      {children}
      {toast && (
        <div ref={ref} popover="manual" role="status" key={toast.key}
          className="fixed inset-auto bottom-[calc(env(safe-area-inset-bottom)+84px)] left-1/2 m-0 flex w-max max-w-[calc(100vw-32px)] -translate-x-1/2 items-center gap-2 rounded-xl bg-ink py-1 pr-2 pl-4 text-white">
          <span className="py-2.5">{toast.text}</span>
          {toast.undo && <button className="min-h-11 px-3 font-semibold text-[#9fd6bb]" onClick={async () => { const u = toast.undo!; setToast(null); try { await u() } catch (e) { show({ text: message(e), bad: true }) } }}>Undo</button>}
        </div>
      )}
    </ToastContext.Provider>
  )
}

// ---------------------------------------------------------------- layout

export function Sheet({ title, onClose, children, footer, left }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; left?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const d = ref.current!
    if (!d.open) d.showModal()
    // The browser would focus Close. With a keyboard, go to the text box; on a phone, don't pop the keyboard over the list.
    const box = matchMedia('(pointer: fine)').matches ? d.querySelector<HTMLElement>('[data-focus]') : null
    ;(box ?? d).focus()
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = overflow; d.close() }
  }, [])
  return (
    <dialog ref={ref} tabIndex={-1} className="sheet" aria-labelledby={id} onCancel={(e) => { if (e.target === ref.current) { e.preventDefault(); onClose() } }}
      onMouseDown={(e) => { if (e.target === ref.current) onClose() }}>
      <header className="flex items-center gap-1 px-2 pt-2 pl-4">
        {left}
        <h2 id={id} className="min-w-0 flex-1 truncate text-lg font-semibold">{title}</h2>
        <button className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-2 pb-6">{children}</div>
      {footer && <footer className="border-t border-line bg-card px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]">{footer}</footer>}
    </dialog>
  )
}

export const Card = ({ title, action, children, className = '' }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) => (
  <section className={`card p-4 ${className}`} aria-label={title}>
    {title && <div className="-mt-1 mb-1 flex min-h-7 items-center justify-between"><h2 className="text-sm font-medium text-mute">{title}</h2>{action}</div>}
    {children}
  </section>
)
export const Skeleton = ({ h }: { h: number }) => <div className="skeleton" style={{ height: h }} aria-hidden="true" />
export const Empty = ({ text, action }: { text: string; action?: ReactNode }) => <div className="py-2 text-mute"><p>{text}</p>{action && <div className="mt-3">{action}</div>}</div>
export const ErrorBox = ({ error, retry }: { error: unknown; retry: () => void }) => (
  <div className="card p-4" role="alert"><p>{message(error)}</p><button className="btn btn-line mt-3" onClick={retry}>Try again</button></div>
)

// ---------------------------------------------------------------- inputs

export const parseNum = (s: string): number | null => {
  const t = s.trim().replace(',', '.')
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) && n >= 0 ? n : null
}
/** Up to 5 digits and 2 decimals: enough for everything here, and keeps a slipped finger from saving 99999999. */
const TYPING = /^\d{0,5}([.,]\d{0,2})?$/

/** A number box that keeps what is being typed ("2.") without fighting the user. */
export function NumField({ value, onChange, label, placeholder, className = '', int, autoFocus }: {
  value: number | null; onChange: (n: number | null) => void; label: string; placeholder?: string; className?: string; int?: boolean; autoFocus?: boolean
}) {
  const [text, setText] = useState(value == null ? '' : String(value))
  useEffect(() => { if (parseNum(text) !== value) setText(value == null ? '' : String(value)) }, [value])
  return (
    <input className={`field text-center ${className}`} inputMode={int ? 'numeric' : 'decimal'} aria-label={label} placeholder={placeholder} value={text} data-focus={autoFocus || undefined}
      onFocus={(e) => e.target.select()} onChange={(e) => { const t = e.target.value; if (!TYPING.test(t) || (int && /[.,]/.test(t))) return; setText(t); onChange(parseNum(t)) }}
      onBlur={() => setText(value == null ? '' : String(value))} />
  )
}

export function Stepper({ value, step, min, onChange, label, placeholder, from }: {
  value: number | null; step: number; min: number; onChange: (n: number | null) => void; label: string; placeholder?: string; from?: number
}) {
  const move = (by: number) => {
    // With nothing typed yet, the first tap fills in the suggested number.
    if (value == null) return onChange(from ?? Math.max(min, by > 0 ? step : min))
    onChange(Math.min(99999, Math.max(min, Math.round((value + by) * 100) / 100)))
  }
  return (
    <div className="flex items-center rounded-xl border border-line bg-card">
      <button className="grid h-11 w-10 flex-none place-items-center text-mute" aria-label={`Less ${label}`} onClick={() => move(-step)}><Icon name="minus" size={16} /></button>
      <NumField value={value} onChange={onChange} label={label} placeholder={placeholder} className="!w-14 !border-0 !bg-transparent !px-0" />
      <button className="grid h-11 w-10 flex-none place-items-center text-mute" aria-label={`More ${label}`} onClick={() => move(step)}><Icon name="plus" size={16} /></button>
    </div>
  )
}

export function Chips<T extends string>({ options, value, onChange, label }: { options: [T, string][]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
      {options.map(([v, t]) => <button key={v} aria-pressed={v === value} className={`btn ${v === value ? 'btn-main' : 'btn-line'}`} onClick={() => onChange(v)}>{t}</button>)}
    </div>
  )
}
export const Labeled = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="block"><span className="mb-1 block text-sm text-mute">{label}</span>{children}</label>
)

export function DateField({ value, max, onChange }: { value: string; max: string; onChange: (d: string) => void }) {
  return <input type="date" aria-label="Date" className="field !w-auto" value={value} max={max} onChange={(e) => { if (e.target.value && e.target.value <= max) onChange(e.target.value) }} />
}

// ---------------------------------------------------------------- visuals

export function Ring({ value, max, children }: { value: number; max: number; children: ReactNode }) {
  const r = 104, c = 2 * Math.PI * r, f = max > 0 ? Math.min(1, value / max) : 0
  return (
    <div className="relative mx-auto grid aspect-square w-full max-w-56 place-items-center">
      <svg viewBox="0 0 224 224" className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx="112" cy="112" r={r} fill="none" stroke="var(--color-line)" strokeWidth="10" />
        <circle className="grow" cx="112" cy="112" r={r} fill="none" stroke="var(--color-accent)" strokeWidth="10" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - f)} opacity={f > 0 ? 1 : 0} />
      </svg>
      <div className="relative text-center">{children}</div>
    </div>
  )
}

export const Bar = ({ value, max, color }: { value: number; max: number; color: string }) => (
  <div className="h-1.5 overflow-hidden rounded-full bg-line" aria-hidden="true">
    <div className="grow h-full rounded-full" style={{ width: `${max > 0 ? Math.min(100, (value / max) * 100) : 0}%`, background: `var(--color-${color})` }} />
  </div>
)

export function Line({ points }: { points: { x: number; y: number }[] }) {
  if (points.length < 2) return null
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y)
  const x0 = Math.min(...xs), x1 = Math.max(...xs), pad = Math.max(0.5, (Math.max(...ys) - Math.min(...ys)) * 0.15)
  const y0 = Math.min(...ys) - pad, y1 = Math.max(...ys) + pad
  const at = (p: { x: number; y: number }) => [6 + ((p.x - x0) / (x1 - x0 || 1)) * 308, 6 + (1 - (p.y - y0) / (y1 - y0)) * 78]
  const last = at(points[points.length - 1])
  return (
    <svg viewBox="0 0 320 90" className="w-full" aria-hidden="true">
      <polyline points={points.map((p) => at(p).join(',')).join(' ')} fill="none" stroke="var(--color-accent)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      {points.map((p, i) => { const [x, y] = at(p); return <circle key={i} cx={x} cy={y} r="2" fill="var(--color-accent)" /> })}
      <circle cx={last[0]} cy={last[1]} r="4.5" fill="var(--color-accent)" stroke="var(--color-card)" strokeWidth="2" />
    </svg>
  )
}
