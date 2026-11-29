import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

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

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** 目前開著的對話框數量；有開著的就讓背景（#root）不可互動 */
let openModals = 0

export function Modal({
  title, onClose, children, footer, wide,
}: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const titleId = useId()
  // 在第一次 render 時記住觸發元素：這時表單欄位的 autoFocus 還沒搶走焦點，
  // 等到 effect 才讀 activeElement 就會拿到姓名欄而不是「新增學生」按鈕
  const [opener] = useState(() => document.activeElement as HTMLElement | null)
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  }, [onClose])

  // 開啟：記住觸發元素、背景設為 inert、焦點移進對話框；關閉：還原焦點
  useEffect(() => {
    const root = document.getElementById('root')
    openModals++
    root?.setAttribute('inert', '')
    document.body.classList.add('no-scroll')
    const el = box.current
    if (el && !el.contains(document.activeElement)) {
      const first = el.querySelector<HTMLElement>('[autofocus]') ?? el.querySelector('.modal-body')?.querySelector<HTMLElement>(FOCUSABLE) ?? el
      first.focus()
    }
    const restoreTo = opener
    return () => {
      openModals--
      if (openModals === 0) {
        root?.removeAttribute('inert')
        document.body.classList.remove('no-scroll')
      }
      if (restoreTo && restoreTo !== document.body && restoreTo.isConnected) restoreTo.focus()
    }
  }, [opener])

  // Escape 關閉、Tab 在對話框內循環
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        closeRef.current()
        return
      }
      if (e.key !== 'Tab' || !box.current) return
      const items = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null || x === document.activeElement)
      if (!items.length) {
        e.preventDefault()
        return
      }
      const first = items[0], last = items[items.length - 1]
      const cur = document.activeElement
      if (!box.current.contains(cur)) {
        e.preventDefault()
        first.focus()
      } else if (e.shiftKey && (cur === first || cur === box.current)) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && cur === last) {
        e.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} tabIndex={-1} className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="modal-head">
          <h3 id={titleId}>{title}</h3>
          <button type="button" className="ghost sm" onClick={onClose} aria-label="關閉">✕</button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}

// 每個按鈕保留自己的可見文字當名稱，群組名稱由外層 Field（group）或 label 提供
export function Segmented<T extends string>({
  value, options, onChange, size, label,
}: { value: T; options: [T, ReactNode][]; onChange: (v: T) => void; size?: 'sm'; label?: string }) {
  return (
    <div className={`seg ${size ?? ''}`} role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={v === value} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>
          {text}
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

/**
 * 單一輸入元件用 <label> 包起來；裡面是一組按鈕時傳 group，
 * 改用 role="group" + aria-labelledby，避免標籤文字蓋掉第一個按鈕的名稱。
 */
export function Field({ label, children, hint, group }: { label: string; children: ReactNode; hint?: ReactNode; group?: boolean }) {
  const id = useId()
  if (group) {
    return (
      <div className="field" role="group" aria-labelledby={id}>
        <span className="field-label" id={id}>{label}</span>
        {children}
        {hint && <span className="field-hint">{hint}</span>}
      </div>
    )
  }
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
