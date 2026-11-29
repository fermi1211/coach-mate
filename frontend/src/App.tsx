import { useCallback, useEffect, useMemo, useState } from 'react'
import './App.css'
import DataIssuesBanner from './DataIssuesBanner'
import Analytics from './pages/Analytics'
import Billing from './pages/Billing'
import Overview from './pages/Overview'
import Schedule from './pages/Schedule'
import SettingsPage from './pages/Settings'
import Students from './pages/Students'
import { LOCAL_ONLY } from './api'
import { EventForm, LeadForm, LessonForm, PaymentForm, StudentForm } from './forms'
import { useStore } from './store'
import { Icon, Modal, NavCtx, type IconName, type Page } from './ui'

const PAGES: { id: Page; label: string }[] = [
  { id: 'overview', label: '總覽' },
  { id: 'students', label: '學生' },
  { id: 'schedule', label: '課表' },
  { id: 'billing', label: '收費' },
  { id: 'analytics', label: '分析' },
  { id: 'settings', label: '設定' },
]

type QuickForm = 'quick' | 'student' | 'lesson' | 'assessment' | 'event' | 'payment' | 'lead'

/** 手機頂部右側按鈕：各頁的主要新增動作 */
const TOP_ACTION: Record<Page, { label: string; form: QuickForm; icon: IconName }> = {
  overview: { label: '排課', form: 'lesson', icon: 'schedule' },
  students: { label: '新增學生', form: 'student', icon: 'students' },
  schedule: { label: '排課', form: 'lesson', icon: 'schedule' },
  billing: { label: '新增收費', form: 'payment', icon: 'billing' },
  analytics: { label: '新增名單', form: 'lead', icon: 'analytics' },
  settings: { label: '快速新增', form: 'quick', icon: 'plus' },
}

const QUICK_ITEMS: [Exclude<QuickForm, 'quick'>, string][] = [
  ['student', '新增學生'],
  ['lesson', '排課'],
  ['assessment', '排檢測'],
  // 手機版沒有頁面上的動作按鈕，個人行程從這裡新增
  ['event', '個人行程'],
  ['payment', '新增收費'],
  ['lead', '新增名單'],
]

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

  const [quick, setQuick] = useState<QuickForm | null>(null)
  const top = TOP_ACTION[page]
  const closeQuick = useCallback(() => setQuick(null), [])

  return (
    <NavCtx.Provider value={nav}>
      <div className="shell">
        <aside className="rail">
          <div className="brand">
            <span className="brandmark" aria-hidden="true">練</span>
            <div>
              教練小幫手
              <small>教練工作台</small>
            </div>
          </div>
          <nav className="rail-nav" aria-label="主要導覽">
            {PAGES.map((p) => (
              <button key={p.id} type="button" aria-current={page === p.id ? 'page' : undefined} onClick={() => go(p.id)}>
                <span className="rail-icon"><Icon name={p.id} /></span>
                {p.label}
              </button>
            ))}
          </nav>
          <div className="rail-note">{LOCAL_ONLY ? '資料存在這台裝置的瀏覽器，記得定期匯出備份。' : '資料存在 Go 後端與 SQLite。'}</div>
        </aside>

        <header className="topbar">
          <button type="button" className="brandmark" aria-label="回到總覽" onClick={() => go('overview')}>練</button>
          <strong>{PAGES.find((p) => p.id === page)?.label}</strong>
          <button type="button" className="square top-action" aria-label={top.label} onClick={() => setQuick(top.form)}>
            <Icon name={top.icon} />
          </button>
        </header>

        <main className="main">
          <div className="inner">
            {error ? <div className="banner error">{error}</div> : loading ? <p className="muted">載入中…</p> : <><DataIssuesBanner />{content}</>}
          </div>
        </main>

        <div className="dock">
          <nav className="dock-nav" aria-label="主要導覽（手機）">
            {PAGES.map((p) => (
              <button key={p.id} type="button" aria-current={page === p.id ? 'page' : undefined} onClick={() => go(p.id)}>
                <span className="dock-icon"><Icon name={p.id} /></span>
                {p.label}
              </button>
            ))}
          </nav>
          <button type="button" className="quick" aria-label="快速新增" onClick={() => setQuick('quick')}>+</button>
        </div>

        {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
      </div>

      {quick === 'quick' && (
        <Modal title="新增" onClose={closeQuick}>
          <div className="quick-list">
            {QUICK_ITEMS.map(([k, label]) => (
              <button key={k} type="button" onClick={() => setQuick(k)}>
                <Icon name="plus" size={17} /> {label}
              </button>
            ))}
          </div>
        </Modal>
      )}
      {quick === 'student' && <StudentForm onClose={closeQuick} />}
      {quick === 'lesson' && <LessonForm onClose={closeQuick} />}
      {quick === 'assessment' && <LessonForm kind="assessment" onClose={closeQuick} />}
      {quick === 'event' && <EventForm onClose={closeQuick} />}
      {quick === 'payment' && <PaymentForm onClose={closeQuick} />}
      {quick === 'lead' && <LeadForm onClose={closeQuick} />}
    </NavCtx.Provider>
  )
}
