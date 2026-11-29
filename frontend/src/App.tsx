import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import './App.css'
import DataIssuesBanner from './DataIssuesBanner'
import Analytics from './pages/Analytics'
import Billing from './pages/Billing'
import Overview from './pages/Overview'
import Schedule from './pages/Schedule'
import SettingsPage from './pages/Settings'
import Students from './pages/Students'
import { useStore } from './store'
import { NavCtx, type Page } from './ui'

const PAGES: { id: Page; label: string; icon: ReactNode }[] = [
  { id: 'overview', label: '總覽', icon: <Icon d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" /> },
  { id: 'students', label: '學生', icon: <Icon d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1M16 3.5a4 4 0 0 1 0 7.5M22 21v-1a6 6 0 0 0-4-5.6" /> },
  { id: 'schedule', label: '課表', icon: <Icon d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4" /> },
  { id: 'billing', label: '收費', icon: <Icon d="M3 6h18v12H3zM3 10h18M7 15h3" /> },
  { id: 'analytics', label: '分析', icon: <Icon d="M4 20V4M4 20h16M8 16l4-5 3 3 5-6" /> },
  { id: 'settings', label: '設定', icon: <Icon d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /> },
]

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}

const pageFromHash = (): Page => {
  const h = location.hash.replace('#/', '') as Page
  return PAGES.some((p) => p.id === h) ? h : 'overview'
}

export default function App() {
  const { settings, loading, error, toastMsg } = useStore()
  const [page, setPage] = useState<Page>(pageFromHash)
  const [intent, setIntent] = useState<string>()

  useEffect(() => {
    const onHash = () => setPage(pageFromHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  // 主題：跟隨系統／淺色／深色
  useEffect(() => {
    const root = document.documentElement
    if (settings.theme === 'system') delete root.dataset.theme
    else root.dataset.theme = settings.theme
  }, [settings.theme])

  const go = useCallback((p: Page, i?: string) => {
    setIntent(i)
    if (location.hash !== `#/${p}`) location.hash = `#/${p}`
    setPage(p)
    window.scrollTo({ top: 0 })
  }, [])
  const clearIntent = useCallback(() => setIntent(undefined), [])
  const nav = useMemo(() => ({ go, intent, clearIntent }), [go, intent, clearIntent])

  const content = {
    overview: <Overview />,
    students: <Students />,
    schedule: <Schedule />,
    billing: <Billing />,
    analytics: <Analytics />,
    settings: <SettingsPage />,
  }[page]

  return (
    <NavCtx.Provider value={nav}>
      <div className="shell">
        <aside className="sidebar">
          <div className="brand">
            <div className="brand-logo">練</div>
            <div>
              <div className="brand-name">教練小幫手</div>
              <div className="brand-sub">WEB</div>
            </div>
          </div>
          <nav className="side-nav">
            {PAGES.map((p) => (
              <button key={p.id} type="button" className={page === p.id ? 'on' : ''} onClick={() => go(p.id)}>
                {p.icon}
                {p.label}
              </button>
            ))}
          </nav>
        </aside>
        <main className="main">
          {error ? <div className="banner error">{error}</div> : loading ? <p className="muted">載入中…</p> : <><DataIssuesBanner />{content}</>}
        </main>
        <nav className="tabbar">
          {PAGES.map((p) => (
            <button key={p.id} type="button" className={page === p.id ? 'on' : ''} onClick={() => go(p.id)}>
              {p.icon}
              <span>{p.label}</span>
            </button>
          ))}
        </nav>
        {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
      </div>
    </NavCtx.Provider>
  )
}
