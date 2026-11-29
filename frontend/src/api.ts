import type { CollectionName, Settings, Snapshot } from './types'

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) {
    let msg = `HTTP ${res.status}`
    try {
      msg = (await res.json()).error ?? msg
    } catch {
      /* 非 JSON 錯誤 */
    }
    throw new Error(msg)
  }
  return res.status === 204 ? (undefined as T) : res.json()
}

const serverApi = {
  loadAll: () => req<Snapshot>('GET', '/data'),
  put: <T extends { id: string }>(col: CollectionName, doc: T) =>
    req<T>('PUT', `/${col}/${encodeURIComponent(doc.id)}`, doc),
  /** 後端沒有批次 API，逐筆送出；呼叫端用固定 ID，重試時會覆蓋而不會重複 */
  putMany: async <T extends { id: string }>(col: CollectionName, docs: T[]) => {
    await Promise.all(docs.map((doc) => req<T>('PUT', `/${col}/${encodeURIComponent(doc.id)}`, doc)))
  },
  remove: (col: CollectionName, id: string) => req<void>('DELETE', `/${col}/${encodeURIComponent(id)}`),
  /** 移除載入時被隔離的原始紀錄；後端的資料一定有 id */
  removeRaw: async (col: CollectionName, raws: unknown[]) => {
    const ids = raws.map((r) => (r as { id?: unknown })?.id).filter((id): id is string => typeof id === 'string')
    await Promise.all(ids.map((id) => req<void>('DELETE', `/${col}/${encodeURIComponent(id)}`)))
  },
  saveSettings: (s: Settings) => req<Settings>('PUT', '/settings', s),
  /** 只寫入有變動的欄位；後端沒有欄位層級 API，先讀最新設定再合併 */
  patchSettings: async (patch: Partial<Settings>, base: Settings) => {
    const latest = (await req<Snapshot>('GET', '/data')).settings
    return req<Settings>('PUT', '/settings', { ...base, ...(latest ?? {}), ...patch })
  },
  importAll: (snap: Snapshot) => req<void>('POST', '/import', snap),
  clearAll: () => req<void>('DELETE', '/data'),
}

// ---- 靜態版（GitHub Pages）：沒有後端，資料存在這台裝置的瀏覽器 ----
// 以 `npm run build:static` 打包時啟用，介面與 serverApi 相同。

const KEY = 'coach-mate:v1'
const COLS: CollectionName[] = ['students', 'lessons', 'payments', 'leads', 'measurements', 'workouts', 'events']

function emptySnap(): Snapshot {
  return { version: 1, settings: null, data: Object.fromEntries(COLS.map((c) => [c, []])) }
}

function readSnap(): Snapshot {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return emptySnap()
    const snap = JSON.parse(raw) as Snapshot
    const data = { ...emptySnap().data }
    for (const c of COLS) if (Array.isArray(snap.data?.[c])) data[c] = snap.data[c] as never
    return { version: 1, settings: snap.settings ?? null, data }
  } catch {
    return emptySnap()
  }
}

function writeSnap(snap: Snapshot) {
  try {
    localStorage.setItem(KEY, JSON.stringify(snap))
  } catch {
    throw new Error('瀏覽器無法儲存資料（可能是無痕模式或空間不足）')
  }
}

const localApi: typeof serverApi = {
  loadAll: async () => readSnap(),
  put: async (col, doc) => {
    const snap = readSnap()
    const list = snap.data[col] as { id: string }[]
    const i = list.findIndex((x) => x.id === doc.id)
    if (i >= 0) list[i] = doc
    else list.push(doc)
    writeSnap(snap)
    return doc
  },
  // 整批在記憶體裡改好再寫一次，localStorage 寫入失敗時一筆都不會存進去
  putMany: async (col, docs) => {
    if (!docs.length) return
    const snap = readSnap()
    const list = snap.data[col] as { id: string }[]
    for (const doc of docs) {
      const i = list.findIndex((x) => x.id === doc.id)
      if (i >= 0) list[i] = doc
      else list.push(doc)
    }
    writeSnap(snap)
  },
  // 被隔離的紀錄可能連 id 都沒有，用整筆內容比對後移除
  removeRaw: async (col, raws) => {
    const drop = new Set(raws.map((r) => JSON.stringify(r)))
    const snap = readSnap()
    ;(snap.data as Record<string, unknown[]>)[col] = (snap.data[col] as unknown[]).filter((x) => !drop.has(JSON.stringify(x)))
    writeSnap(snap)
  },
  remove: async (col, id) => {
    const snap = readSnap()
    const list = snap.data[col] as { id: string }[]
    const i = list.findIndex((x) => x.id === id)
    if (i < 0) throw new Error('找不到資料')
    list.splice(i, 1)
    writeSnap(snap)
  },
  saveSettings: async (s) => {
    const snap = readSnap()
    snap.settings = s
    writeSnap(snap)
    return s
  },
  // 先讀這台瀏覽器裡最新的設定再合併，避免另一個分頁剛存的欄位被舊畫面蓋掉
  patchSettings: async (patch, base) => {
    const snap = readSnap()
    snap.settings = { ...base, ...(snap.settings ?? {}), ...patch }
    writeSnap(snap)
    return snap.settings
  },
  importAll: async (snap) => {
    const next = emptySnap()
    next.settings = snap.settings ?? null
    for (const c of COLS) if (Array.isArray(snap.data?.[c])) next.data[c] = snap.data[c] as never
    writeSnap(next)
  },
  clearAll: async () => writeSnap(emptySnap()),
}

/** true = 靜態版，資料只存在瀏覽器 */
export const LOCAL_ONLY = import.meta.env.VITE_STORAGE === 'local'

export const api = LOCAL_ONLY ? localApi : serverApi

/** 靜態版用的 localStorage key，給分頁同步監聽用 */
export const LOCAL_KEY = KEY
