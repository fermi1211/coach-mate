import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'

export type Page = 'overview' | 'students' | 'schedule' | 'billing' | 'analytics' | 'settings'

/** 頁面間跳轉，intent 用來帶「打開新增表單」之類的動作 */
export type Nav = { go: (page: Page, intent?: string) => void; intent?: string; clearIntent: () => void }
export const NavCtx = createContext<Nav>({ go: () => {}, clearIntent: () => {} })
export const useNav = () => useContext(NavCtx)

/** 消耗一次性的 intent（例如從總覽點「新增學生」跳過來後自動開表單） */
export function useIntent(name: string, run: () => void) {
  const { intent, clearIntent } = useNav()
  const ran = useRef(false)
  useEffect(() => {
    if (intent === name && !ran.current) {
      ran.current = true
      clearIntent()
      run()
    }
  }, [intent, name, run, clearIntent])
}

export function Modal({
  title, onClose, children, footer, wide,
}: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    document.body.classList.add('no-scroll')
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.classList.remove('no-scroll')
    }
  }, [onClose])
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button type="button" className="ghost sm" onClick={onClose} aria-label="關閉">✕</button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  )
}

export function Segmented<T extends string>({
  value, options, onChange, size,
}: { value: T; options: [T, ReactNode][]; onChange: (v: T) => void; size?: 'sm' }) {
  return (
    <div className={`seg ${size ?? ''}`} role="tablist">
      {options.map(([v, label]) => (
        <button key={v} type="button" role="tab" aria-selected={v === value} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  )
}

export function Stat({ value, label, sub, accent }: { value: ReactNode; label: string; sub?: ReactNode; accent?: boolean }) {
  return (
    <div className={`stat ${accent ? 'accent' : ''}`}>
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  )
}

export function Card({ title, extra, children, className }: { title?: ReactNode; extra?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className ?? ''}`}>
      {(title || extra) && (
        <div className="card-head">
          {title && <h2>{title}</h2>}
          {extra && <div className="card-extra">{extra}</div>}
        </div>
      )}
      {children}
    </section>
  )
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  )
}

export function PageHead({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p className="muted">{sub}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  )
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>

export function Bar({ value, max, color }: { value: number; max: number; color?: string }) {
  return (
    <div className="bar">
      <div style={{ width: `${max ? Math.min(100, (value / max) * 100) : 0}%`, background: color }} />
    </div>
  )
}

export const TagChip = ({ name, color }: { name: string; color: string }) => (
  <span className="chip" style={{ ['--c' as string]: color }}>{name}</span>
)

export const num = (v: string) => (v === '' ? 0 : Number(v))
