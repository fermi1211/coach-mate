import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, LOCAL_ONLY } from './api'
import type { CollectionName, Collections, Settings, Snapshot } from './types'
import { uid } from './util'

export const defaultSettings = (): Settings => ({
  workType: 'self',
  role: 'freelance',
  billingDefault: 'package',
  venues: [],
  defaultDuration: 60,
  minutesPerCredit: 0,
  lowRemaining: 3,
  inactiveDays: 14,
  theme: 'system',
  customFields: [
    { id: uid(), name: '性別', type: 'select', options: ['男', '女', '其他'] },
    { id: uid(), name: '生日', type: 'date', options: [] },
    { id: uid(), name: '職業', type: 'text', options: [] },
  ],
  plans: [
    { id: uid(), name: '體驗', sessions: 1, total: 1200 },
    { id: uid(), name: '10 堂', sessions: 10, total: 11000 },
    { id: uid(), name: '20 堂', sessions: 20, total: 20000 },
  ],
  tags: [],
  salary: {
    mode: 'lesson',
    baseRate: 50,
    lessonTiers: [],
    salesRate: 0,
    salesTiers: [],
    baseSalary: 0,
    baseMode: 'add',
    baseThreshold: 40,
  },
})

const emptyData = (): Collections => ({ students: [], lessons: [], payments: [], leads: [] })

type Doc<C extends CollectionName> = Collections[C][number]

type Store = {
  data: Collections
  settings: Settings
  loading: boolean
  error: string
  save: <C extends CollectionName>(col: C, doc: Doc<C>) => Promise<void>
  saveMany: <C extends CollectionName>(col: C, docs: Doc<C>[]) => Promise<void>
  remove: (col: CollectionName, id: string) => Promise<void>
  removeMany: (col: CollectionName, ids: string[]) => Promise<void>
  updateSettings: (patch: Partial<Settings>) => Promise<void>
  replaceAll: (snap: Snapshot) => Promise<void>
  clearAll: () => Promise<void>
  snapshot: () => Snapshot
  toast: (msg: string) => void
  toastMsg: string
}

const Ctx = createContext<Store | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Collections>(emptyData)
  const [settings, setSettings] = useState<Settings>(defaultSettings)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [toastMsg, setToastMsg] = useState('')
  const settingsRef = useRef(settings)

  const toast = useCallback((msg: string) => {
    setToastMsg(msg)
    window.setTimeout(() => setToastMsg((m) => (m === msg ? '' : m)), 2600)
  }, [])

  const load = useCallback(async () => {
    try {
      const snap = await api.loadAll()
      setData({ ...emptyData(), ...snap.data } as Collections)
      const merged = { ...defaultSettings(), ...(snap.settings ?? {}) }
      settingsRef.current = merged
      setSettings(merged)
      setError('')
    } catch {
      setError(LOCAL_ONLY ? '無法讀取瀏覽器裡的資料' : '連不到後端，請確認 Go server 有在跑（cd backend && go run .）')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  // 樂觀更新：先改畫面再送 API，失敗就重新載入並提示
  const guard = useCallback(
    async (p: Promise<unknown>) => {
      try {
        await p
      } catch (e) {
        toast(`儲存失敗：${(e as Error).message}`)
        await load()
      }
    },
    [load, toast],
  )

  const saveMany = useCallback(
    async <C extends CollectionName>(col: C, docs: Doc<C>[]) => {
      setData((d) => {
        const list = [...(d[col] as Doc<C>[])]
        for (const doc of docs) {
          const i = list.findIndex((x) => x.id === doc.id)
          if (i >= 0) list[i] = doc
          else list.push(doc)
        }
        return { ...d, [col]: list }
      })
      await guard(Promise.all(docs.map((doc) => api.put(col, doc))))
    },
    [guard],
  )

  const save = useCallback(
    <C extends CollectionName>(col: C, doc: Doc<C>) => saveMany(col, [doc]),
    [saveMany],
  )

  const removeMany = useCallback(
    async (col: CollectionName, ids: string[]) => {
      const set = new Set(ids)
      setData((d) => ({ ...d, [col]: (d[col] as { id: string }[]).filter((x) => !set.has(x.id)) }))
      await guard(Promise.all(ids.map((id) => api.remove(col, id))))
    },
    [guard],
  )

  const remove = useCallback((col: CollectionName, id: string) => removeMany(col, [id]), [removeMany])

  const updateSettings = useCallback(
    async (patch: Partial<Settings>) => {
      const next = { ...settingsRef.current, ...patch }
      settingsRef.current = next
      setSettings(next)
      await guard(api.saveSettings(next))
    },
    [guard],
  )

  const replaceAll = useCallback(
    async (snap: Snapshot) => {
      await api.importAll(snap)
      await load()
    },
    [load],
  )

  const clearAll = useCallback(async () => {
    await api.clearAll()
    await api.saveSettings(defaultSettings())
    await load()
  }, [load])

  const snapshot = useCallback((): Snapshot => ({ version: 1, settings, data }), [settings, data])

  const value = useMemo(
    () => ({
      data, settings, loading, error, save, saveMany, remove, removeMany,
      updateSettings, replaceAll, clearAll, snapshot, toast, toastMsg,
    }),
    [data, settings, loading, error, save, saveMany, remove, removeMany, updateSettings, replaceAll, clearAll, snapshot, toast, toastMsg],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useStore() {
  const s = useContext(Ctx)
  if (!s) throw new Error('useStore must be inside StoreProvider')
  return s
}
