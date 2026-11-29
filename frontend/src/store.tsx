import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, LOCAL_KEY, LOCAL_ONLY } from './api'
import { DEFAULT_FIELD_IDS, flagAmbiguousFields, recoverOrphanFields } from './legacy'
import type { CollectionName, Collections, Settings, Snapshot } from './types'
import { today } from './util'
import { fillMissing, normalizeSettings, parseSnapshot, triageCollections, type BrokenRecord, type RepairedRecord } from './validate'

// 內建欄位與方案用固定 ID（見 legacy.ts）：設定還沒存過時，每次載入產生的預設值也能對上學生已填的資料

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

type Doc<C extends CollectionName> = Collections[C][number]

export type DataIssues = { repaired: RepairedRecord[]; broken: BrokenRecord[] }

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
  /** 載入時發現的舊版不完整資料 */
  issues: DataIssues
  /** 把自動補齊的紀錄寫回儲存 */
  acceptRepairs: () => Promise<boolean>
  /** 從儲存移除被隔離的原始紀錄 */
  dropBroken: () => Promise<boolean>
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
  const [issues, setIssues] = useState<DataIssues>({ repaired: [], broken: [] })

  const toast = useCallback((msg: string) => {
    setToastMsg(msg)
    window.setTimeout(() => setToastMsg((m) => (m === msg ? '' : m)), 2600)
  }, [])

  const load = useCallback(async () => {
    try {
      const snap = await api.loadAll()
      // 逐筆檢查既存紀錄：只缺選填欄位的在記憶體裡補齊，缺關鍵資料的先隔離（儲存裡的原始內容不動）
      const triage = triageCollections(snap.data ?? {}, today())
      const loaded = triage.data
      // 逐欄修補設定：舊版可能寫入過不完整的設定，不能讓頁面因此白畫面
      const merged = normalizeSettings(snap.settings, defaultSettings())
      try {
        if (!snap.settings) {
          // 第一次使用：立刻把預設設定存起來，之後欄位定義就固定了
          const recovered = recoverOrphanFields(loaded.students)
          const changed = recovered.filter((x, i) => x !== loaded.students[i])
          loaded.students = recovered
          await api.putMany('students', changed)
          await api.saveSettings(merged)
        }
        // 無法判斷歸屬的舊欄位值，標記出來讓使用者在學生編輯畫面確認
        const flagged = flagAmbiguousFields(loaded.students, merged.customFields)
        if (flagged.length) {
          await api.putMany('students', flagged)
          const byId = new Map(flagged.map((x) => [x.id, x]))
          loaded.students = loaded.students.map((x) => byId.get(x.id) ?? x)
        }
      } catch {
        /* 存不進去（例如無痕模式）就先用記憶體裡的值 */
      }
      setData(loaded)
      setIssues({ repaired: triage.repaired, broken: triage.broken })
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
      // 一次寫入整批：靜態版是單次寫入，不會只存進一部分
      const ok = await guard(api.putMany(col, docs))
      if (ok) {
        // 透過表單存過的紀錄已經是完整的，從「待確認補齊」提示中拿掉
        const ids = new Set(docs.map((d) => d.id))
        setIssues((x) => (x.repaired.some((r) => r.col === col && ids.has(r.doc.id)) ? { ...x, repaired: x.repaired.filter((r) => !(r.col === col && ids.has(r.doc.id))) } : x))
      }
      return ok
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
      const ok = await guard(Promise.all(ids.map((id) => api.remove(col, id))))
      if (ok) {
        // 已刪除的紀錄不再需要補齊，提示要跟著更新
        setIssues((x) => (x.repaired.some((r) => r.col === col && set.has(r.doc.id)) ? { ...x, repaired: x.repaired.filter((r) => !(r.col === col && set.has(r.doc.id))) } : x))
      }
      return ok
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

  // 確認補齊：以儲存裡「現在」的紀錄重新判斷缺哪些欄位，只補仍然缺少的。
  // 提示出現後使用者可能已經在這頁或另一個分頁編輯過，不能用載入時的快照整筆寫回。
  const acceptRepairs = useCallback(async () => {
    const ok = await guard(
      (async () => {
        const latest = await api.loadAll()
        const t = today()
        for (const col of [...new Set(issues.repaired.map((r) => r.col))]) {
          const list = (latest.data?.[col] ?? []) as unknown[]
          const docs: { id: string }[] = []
          for (const r of issues.repaired.filter((x) => x.col === col)) {
            const current = list.find((x) => (x as { id?: unknown })?.id === r.doc.id)
            if (current === undefined) continue // 已被刪除
            const res = fillMissing(col, current, t)
            if ('doc' in res && res.filled.length) docs.push(res.doc)
          }
          if (docs.length) await api.putMany(col, docs as never[])
        }
      })(),
    )
    // 重新載入：畫面與提示都以儲存裡的最新內容為準
    await load()
    return ok
  }, [issues, guard, load])

  const dropBroken = useCallback(async () => {
    const cols = [...new Set(issues.broken.map((r) => r.col))]
    const ok = await guard(Promise.all(cols.map((c) => api.removeRaw(c, issues.broken.filter((r) => r.col === c).map((r) => r.raw)))))
    if (ok) setIssues((x) => ({ ...x, broken: [] }))
    return ok
  }, [issues, guard])

  const clearAll = useCallback(async () => {
    await api.clearAll()
    await api.saveSettings(defaultSettings())
    await load()
  }, [load])

  const snapshot = useCallback((): Snapshot => ({ version: 1, settings, data }), [settings, data])

  const value = useMemo(
    () => ({
      data, settings, loading, error, save, saveMany, remove, removeMany,
      updateSettings, issues, acceptRepairs, dropBroken, replaceAll, clearAll, snapshot, toast, toastMsg,
    }),
    [data, settings, loading, error, save, saveMany, remove, removeMany, updateSettings, issues, acceptRepairs, dropBroken, replaceAll, clearAll, snapshot, toast, toastMsg],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useStore() {
  const s = useContext(Ctx)
  if (!s) throw new Error('useStore must be inside StoreProvider')
  return s
}
