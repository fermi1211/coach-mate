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

/**
 * 開著的對話框堆疊（後開的在最上面）。
 * 只有最上層處理 Escape 與 Tab；下層對話框與背景（#root）都設為 inert，
 * 避免一次 Escape 同時關掉兩層，或焦點跑到下層。
 */
const modalStack: { token: object; el: HTMLElement | null }[] = []
const isTop = (token: object) => modalStack.at(-1)?.token === token
function syncInert() {
  const root = document.getElementById('root')
  if (modalStack.length) root?.setAttribute('inert', '')
  else root?.removeAttribute('inert')
  modalStack.forEach((m, i) => {
    if (i === modalStack.length - 1) m.el?.removeAttribute('inert')
    else m.el?.setAttribute('inert', '')
  })
  document.body.classList.toggle('no-scroll', modalStack.length > 0)
}

export function Modal({
  title, onClose, children, footer, wide,
}: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const backdrop = useRef<HTMLDivElement>(null)
  const [token] = useState(() => ({}))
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
    modalStack.push({ token, el: backdrop.current })
    syncInert()
    const el = box.current
    if (el && !el.contains(document.activeElement)) {
      const first = el.querySelector<HTMLElement>('[autofocus]') ?? el.querySelector('.modal-body')?.querySelector<HTMLElement>(FOCUSABLE) ?? el
      first.focus()
    }
    const restoreTo = opener
    return () => {
      const i = modalStack.findIndex((m) => m.token === token)
      if (i >= 0) modalStack.splice(i, 1)
      // 先解除下一層的 inert，焦點才能回到下層裡的觸發按鈕
      syncInert()
      if (restoreTo && restoreTo !== document.body && restoreTo.isConnected) restoreTo.focus()
    }
  }, [opener, token])

  // Escape 關閉、Tab 在對話框內循環
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isTop(token)) return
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
  }, [token])

  return createPortal(
    <div ref={backdrop} className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} tabIndex={-1} className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="modal-head">
          <h3 id={titleId}>{title}</h3>
          <button type="button" className="square ghost" onClick={onClose} aria-label="關閉">✕</button>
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
  value, options, onChange, size, label, className,
}: { value: T; options: [T, ReactNode][]; onChange: (v: T) => void; size?: 'sm'; label?: string; className?: string }) {
  return (
    <div className={`tabset ${size ?? ''} ${className ?? ''}`} role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={v === value} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  )
}

/** 統計格：標籤在上、數值、補充說明 */
export function Stat({ value, label, sub, accent }: { value: ReactNode; label: string; sub?: ReactNode; accent?: boolean }) {
  return (
    <div className={`stat ${accent ? 'accent' : ''}`}>
      <span className="stat-label">{label}</span>
      <strong className="stat-value">{value}</strong>
      {sub && <span className="stat-sub">{sub}</span>}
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

/** 頁首：電腦版顯示大標題與動作按鈕；手機版標題移到頂部列，動作改由頂部按鈕與「＋」提供 */
export function PageHead({ title, sub, actions, eyebrow }: { title: string; sub?: ReactNode; actions?: ReactNode; eyebrow?: string }) {
  return (
    <header className="page-head with-topbar">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  )
}

/** 空狀態：可帶圖示、標題與動作 */
export function Empty({ children, title, icon, action }: { children?: ReactNode; title?: string; icon?: IconName; action?: ReactNode }) {
  return (
    <div className="empty">
      {icon && <Avatar><Icon name={icon} /></Avatar>}
      {title && <strong>{title}</strong>}
      {children && <p>{children}</p>}
      {action && <div className="mt">{action}</div>}
    </div>
  )
}

/** 進度條（堂數、分佈、排行） */
export function Meter({ value, max, tone }: { value: number; max: number; tone?: 'amber' }) {
  const pct = max ? Math.max(0, Math.min(100, (value / max) * 100)) : 0
  return (
    <div className={`meter ${tone ?? ''}`} aria-hidden="true">
      <b style={{ width: `${pct}%` }} />
    </div>
  )
}

export type Tone = 'blue' | 'green' | 'amber' | 'red' | 'violet' | 'gray'

/** 狀態膠囊 */
export const Tag = ({ children, tone = 'blue' }: { children: ReactNode; tone?: Tone }) => <span className={`tag ${tone}`}>{children}</span>

/** 使用者自訂顏色的標籤 */
export const TagChip = ({ name, color }: { name: string; color: string }) => (
  <span className="tag custom" style={{ ['--c' as string]: color }}>{name}</span>
)

const AVATAR_TONES = ['', 'green', 'amber', 'violet'] as const
/** 依名字固定配色，同一個人每次顏色都一樣 */
const toneOf = (name: string) => AVATAR_TONES[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_TONES.length]

export function Avatar({ children, name, tone }: { children?: ReactNode; name?: string; tone?: string }) {
  return (
    <span className={`avatar ${tone ?? (name ? toneOf(name) : '')}`} aria-hidden="true">
      {children ?? (name ? [...name][0] : '')}
    </span>
  )
}

// ---------------- 圖示 ----------------
const ICON_PATHS = {
  overview: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  students: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1M16 3.5a4 4 0 0 1 0 7.5M22 21v-1a6 6 0 0 0-4-5.6',
  schedule: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  billing: 'M3 6h18v12H3zM3 10h18M7 15h3',
  analytics: 'M4 20V4M4 20h16M8 16l4-5 3 3 5-6',
  settings:
    'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-4.3-4.3',
  plus: 'M12 5v14M5 12h14',
} as const
export type IconName = keyof typeof ICON_PATHS

export function Icon({ name, size = 19 }: { name: IconName; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICON_PATHS[name]} />
    </svg>
  )
}

export const num = (v: string) => (v === '' ? 0 : Number(v))
