import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, LOCAL_KEY, LOCAL_ONLY } from './api'
import type { CollectionName, Collections, Settings, Snapshot, Student } from './types'
import { parseSnapshot } from './validate'

// 內建欄位與方案用固定 ID：設定還沒存過時，每次載入產生的預設值也能對上學生已填的資料
const DEFAULT_FIELD_IDS = { gender: 'cf-gender', birthday: 'cf-birthday', job: 'cf-job' } as const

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
    { id: DEFAULT_FIELD_IDS.gender, name: '性別', type: 'select', options: ['男', '女', '其他'] },
    { id: DEFAULT_FIELD_IDS.birthday, name: '生日', type: 'date', options: [] },
    { id: DEFAULT_FIELD_IDS.job, name: '職業', type: 'text', options: [] },
  ],
  plans: [
    { id: 'plan-trial', name: '體驗', sessions: 1, total: 1200 },
    { id: 'plan-10', name: '10 堂', sessions: 10, total: 11000 },
    { id: 'plan-20', name: '20 堂', sessions: 20, total: 20000 },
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

/**
 * 舊版在設定從未儲存時，內建欄位每次載入都會換新 ID，學生填的值就對不上了。
 * 設定為 null 時，學生身上不認得的欄位 ID 一定來自那些內建欄位，依值的樣子對回固定 ID。
 * 原本的 key 與值都保留，方便日後鑑別。
 */
function recoverOrphanFields(students: Student[]): Student[] | null {
  const known = new Set<string>(Object.values(DEFAULT_FIELD_IDS))
  let changed = false
  const next = students.map((st) => {
    const fields = { ...(st.fields ?? {}) }
    for (const [k, v] of Object.entries(st.fields ?? {})) {
      if (known.has(k) || !v) continue
      const target = ['男', '女', '其他'].includes(v)
        ? DEFAULT_FIELD_IDS.gender
        : /^\d{4}-\d{2}-\d{2}$/.test(v)
          ? DEFAULT_FIELD_IDS.birthday
          : DEFAULT_FIELD_IDS.job
      if (!fields[target]) {
        fields[target] = v
        changed = true
      }
    }
    return changed ? { ...st, fields } : st
  })
  return changed ? next : null
}

type Doc<C extends CollectionName> = Collections[C][number]

type Store = {
  data: Collections
  settings: Settings
  loading: boolean
  error: string
  /** 回傳 true 代表已寫入成功；失敗時已提示並重新載入，表單應保持開啟讓使用者重試 */
  save: <C extends CollectionName>(col: C, doc: Doc<C>) => Promise<boolean>
  saveMany: <C extends CollectionName>(col: C, docs: Doc<C>[]) => Promise<boolean>
  remove: (col: CollectionName, id: string) => Promise<boolean>
  removeMany: (col: CollectionName, ids: string[]) => Promise<boolean>
  updateSettings: (patch: Partial<Settings>) => Promise<boolean>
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
      const loaded = { ...emptyData(), ...snap.data } as Collections
      const merged = { ...defaultSettings(), ...(snap.settings ?? {}) }
      if (!snap.settings) {
        // 第一次使用：立刻把預設設定存起來，之後欄位定義就固定了
        const recovered = recoverOrphanFields(loaded.students)
        try {
          if (recovered) {
            await Promise.all(recovered.map((st) => api.put('students', st)))
            loaded.students = recovered
          }
          await api.saveSettings(merged)
        } catch {
          /* 存不進去（例如無痕模式）就先用記憶體裡的預設值 */
        }
      }
      setData(loaded)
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

  // 同一個瀏覽器開了別的分頁並改了資料，就重新載入，讓畫面跟儲存內容一致
  useEffect(() => {
    if (!LOCAL_ONLY) return
    const onStorage = (e: StorageEvent) => {
      if (e.key === LOCAL_KEY) load()
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [load])

  // 樂觀更新：先改畫面再送 API，失敗就重新載入並提示，回傳是否成功
  const guard = useCallback(
    async (p: Promise<unknown>) => {
      try {
        await p
        return true
      } catch (e) {
        toast(`儲存失敗：${(e as Error).message}`)
        await load()
        return false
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
      return guard(Promise.all(docs.map((doc) => api.put(col, doc))))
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
      return guard(Promise.all(ids.map((id) => api.remove(col, id))))
    },
    [guard],
  )

  const remove = useCallback((col: CollectionName, id: string) => removeMany(col, [id]), [removeMany])

  const updateSettings = useCallback(
    async (patch: Partial<Settings>) => {
      const next = { ...settingsRef.current, ...patch }
      settingsRef.current = next
      setSettings(next)
      // 只寫入這次改的欄位，其他欄位以儲存裡最新的為準
      return guard(api.patchSettings(patch, next))
    },
    [guard],
  )

  const replaceAll = useCallback(
    async (snap: Snapshot) => {
      // 再驗證一次，確保任何入口都不會把格式錯誤的資料寫進去
      await api.importAll(parseSnapshot(snap))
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
