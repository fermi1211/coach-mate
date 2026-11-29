// 備份檔驗證：檔案匯入與貼上文字共用，通過驗證才會取代現有資料
import type { Collections, Settings, Snapshot } from './types'
import { isCalendarDate } from './util'

export const SNAPSHOT_VERSION = 1

type Obj = Record<string, unknown>
type Check = (v: unknown) => boolean

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const str: Check = (v) => typeof v === 'string'
const nonEmpty: Check = (v) => typeof v === 'string' && v.trim() !== ''
const numb: Check = (v) => typeof v === 'number' && Number.isFinite(v)
const bool: Check = (v) => typeof v === 'boolean'
const date: Check = (v) => typeof v === 'string' && isCalendarDate(v)
const time: Check = (v) => typeof v === 'string' && /^\d{2}:\d{2}$/.test(v)
const oneOf = (...xs: string[]): Check => (v) => typeof v === 'string' && xs.includes(v)
const opt = (c: Check): Check => (v) => v === undefined || v === null || c(v)
const strArr: Check = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string')
const strMap: Check = (v) => isObj(v) && Object.values(v).every((x) => typeof x === 'string')
/** 物件陣列：每一筆都要符合 rules */
const recList = (rules: Record<string, Check>): Check => (v) => Array.isArray(v) && v.every((x) => isObj(x) && Object.entries(rules).every(([k, ok]) => ok(x[k])))
const RELATION: Record<string, Check> = { id: nonEmpty, name: str, relation: str, phone: str }
const WORKOUT_ITEM: Record<string, Check> = { name: str, sets: numb, reps: str, weight: str }

export const COLLECTION_LABEL: Record<keyof Collections, string> = {
  students: '學生', lessons: '課程', payments: '收費', leads: '名單', measurements: 'InBody 紀錄', workouts: '訓練菜單', events: '個人行程',
}
const LABEL = COLLECTION_LABEL

export const emptyCollections = (): Collections => ({ students: [], lessons: [], payments: [], leads: [], measurements: [], workouts: [], events: [] })

const RULES: Record<keyof Collections, Record<string, Check>> = {
  students: {
    id: nonEmpty, name: nonEmpty, phone: str, pricePerLesson: numb, billing: opt(oneOf('package', 'single', 'period')),
    owner: oneOf('self', 'company'), tags: strArr, fields: strMap, legacyFields: opt(strMap), expiresOn: opt(date), note: str,
    archived: bool, priorLessons: opt(numb), referrerId: opt(str), relations: opt(recList(RELATION)), substitute: opt(bool),
    createdAt: date,
  },
  lessons: {
    id: nonEmpty, kind: oneOf('lesson', 'assessment'), studentId: opt(str), leadId: opt(str), date, start: time,
    duration: numb, venueId: opt(str), status: oneOf('scheduled', 'attended', 'late', 'absent', 'deduct', 'cancelled'),
    note: str, seriesId: opt(str),
  },
  payments: {
    id: nonEmpty, studentId: nonEmpty, date, amount: numb, method: oneOf('cash', 'transfer', 'card'),
    kind: oneOf('package', 'addon', 'period', 'single', 'deposit', 'other'), sessions: numb, note: str,
    parentId: opt(str), validFrom: opt(date), validUntil: opt(date),
  },
  leads: {
    id: nonEmpty, name: nonEmpty, phone: str, source: str,
    status: oneOf('new', 'contacted', 'assessed', 'converted', 'declined'),
    assessmentResult: opt(oneOf('won', 'lost', 'again')), note: str, createdAt: date, studentId: opt(str),
  },
  measurements: {
    id: nonEmpty, studentId: nonEmpty, date, weight: opt(numb), bodyFat: opt(numb), muscle: opt(numb), bmi: opt(numb),
    visceral: opt(numb), photo: opt(str), note: str,
  },
  workouts: { id: nonEmpty, studentId: nonEmpty, date, title: str, items: recList(WORKOUT_ITEM), note: str },
  events: {
    id: nonEmpty, title: nonEmpty, kind: oneOf('training', 'personal'), date, start: time, duration: numb, note: str, seriesId: opt(str),
  },
}

const SETTINGS_RULES: Record<string, Check> = {
  workType: oneOf('self', 'company'), role: oneOf('club', 'freelance'), billingDefault: oneOf('package', 'single'),
  defaultDuration: numb, minutesPerCredit: numb, lowRemaining: numb, inactiveDays: numb, validityDays: numb,
  theme: oneOf('system', 'light', 'dark'),
}
const SETTINGS_LISTS: Record<string, Record<string, Check>> = {
  venues: { id: nonEmpty, name: str, address: str, costType: oneOf('perLesson', 'percent'), costValue: numb },
  customFields: { id: nonEmpty, name: str, type: oneOf('text', 'number', 'date', 'select'), options: strArr },
  plans: { id: nonEmpty, name: str, sessions: numb, total: numb },
  tags: { id: nonEmpty, name: str, color: str },
}

// 薪資規則是巢狀物件：載入時只做淺層合併，所以每個欄位都必須完整
const SALARY_RULES: Record<string, Check> = {
  mode: oneOf('lesson', 'sales', 'both'), baseRate: numb, salesRate: numb, baseSalary: numb,
  baseMode: oneOf('add', 'dropAfter', 'max'), baseThreshold: numb,
}
const SALARY_LISTS: Record<string, Record<string, Check>> = {
  lessonTiers: { min: numb, rate: numb },
  salesTiers: { min: numb, kind: oneOf('rate', 'fixed'), value: numb },
}

/** 錯誤訊息與提示用的中文欄位名稱 */
const FIELD_LABEL: Record<string, string> = {
  id: '識別碼', name: '姓名', phone: '電話', pricePerLesson: '每堂費用', billing: '計費方式', owner: '學生歸屬',
  tags: '標籤', fields: '自訂欄位', legacyFields: '待確認舊欄位', expiresOn: '到期日', note: '備註', archived: '封存狀態',
  priorLessons: '之前已上堂數', createdAt: '建立日期', kind: '類型', studentId: '學生', leadId: '名單', date: '日期',
  start: '開始時間', duration: '時長', venueId: '地點', status: '狀態', seriesId: '重複系列', amount: '金額',
  method: '付款方式', sessions: '堂數', source: '來源', assessmentResult: '檢測結果', mode: '計薪方式',
  baseRate: '鐘點抽成', salesRate: '簽約抽成', baseSalary: '底薪', baseMode: '底薪方式', baseThreshold: '堂數門檻',
  lessonTiers: '鐘點級距', salesTiers: '業績級距', min: '門檻', rate: '抽成', value: '數值',
  referrerId: '介紹人', relations: '關係人', substitute: '代課', parentId: '綁定主約', validFrom: '開始日', validUntil: '到期日',
  weight: '體重', bodyFat: '體脂率', muscle: '骨骼肌', bmi: 'BMI', visceral: '內臟脂肪', photo: '照片', title: '標題', items: '動作',
}
export const fieldLabel = (k: string) => (FIELD_LABEL[k] ? `${FIELD_LABEL[k]}（${k}）` : k)

export class ImportError extends Error {}

function checkRecord(rec: unknown, rules: Record<string, Check>, where: string) {
  if (!isObj(rec)) throw new ImportError(`${where}不是物件`)
  for (const [k, ok] of Object.entries(rules)) {
    if (!ok(rec[k])) throw new ImportError(`${where}的「${fieldLabel(k)}」欄位缺少或格式不對`)
  }
}

function checkSettings(s: unknown) {
  if (s === null || s === undefined) return
  if (!isObj(s)) throw new ImportError('settings 必須是物件或 null')
  for (const [k, ok] of Object.entries(SETTINGS_RULES)) {
    if (k in s && !ok(s[k])) throw new ImportError(`設定的「${k}」格式不對`)
  }
  for (const [k, rules] of Object.entries(SETTINGS_LISTS)) {
    if (!(k in s)) continue
    const list = s[k]
    if (!Array.isArray(list)) throw new ImportError(`設定的「${k}」必須是陣列`)
    list.forEach((x, i) => checkRecord(x, rules, `設定「${k}」第 ${i + 1} 筆`))
  }
  if ('salary' in s) {
    const sal = s.salary
    if (!isObj(sal)) throw new ImportError('設定的「salary」必須是物件')
    for (const [k, ok] of Object.entries(SALARY_RULES)) {
      if (!ok(sal[k])) throw new ImportError(`薪資規則的「${fieldLabel(k)}」欄位缺少或格式不對`)
    }
    for (const [k, rules] of Object.entries(SALARY_LISTS)) {
      const list = sal[k]
      if (!Array.isArray(list)) throw new ImportError(`薪資規則的「${fieldLabel(k)}」欄位缺少或必須是陣列`)
      list.forEach((x, i) => checkRecord(x, rules, `薪資規則「${k}」第 ${i + 1} 筆`))
    }
  }
}

/** 驗證並整理備份內容；任何一項不合格就丟出 ImportError，不會動到現有資料 */
export function parseSnapshot(raw: unknown): Snapshot {
  if (!isObj(raw)) throw new ImportError('備份內容必須是 JSON 物件')
  if (raw.version !== SNAPSHOT_VERSION) throw new ImportError(`不支援的備份版本（${String(raw.version ?? '缺少')}），目前只支援第 ${SNAPSHOT_VERSION} 版`)
  if (!isObj(raw.data)) throw new ImportError('缺少 data 物件，這不是教練小幫手的備份')
  checkSettings(raw.settings)
  const data: Collections = emptyCollections()
  for (const col of Object.keys(RULES) as (keyof Collections)[]) {
    const list = raw.data[col]
    if (list === undefined) continue
    if (!Array.isArray(list)) throw new ImportError(`data.${col}（${LABEL[col]}）必須是陣列`)
    list.forEach((rec, i) => checkRecord(rec, RULES[col], `${LABEL[col]}第 ${i + 1} 筆`))
    if (col === 'payments') {
      // 跨欄位檢查：包月等有期間的收費，到期日不能早於開始日
      list.forEach((rec, i) => {
        const p = rec as { date: string; validFrom?: string; validUntil?: string }
        const from = p.validFrom ?? p.date
        if (p.validUntil && p.validUntil < from) throw new ImportError(`${LABEL[col]}第 ${i + 1} 筆的到期日（${p.validUntil}）早於開始日（${from}）`)
      })
    }
    const ids = new Set<string>()
    for (const rec of list as { id: string }[]) {
      if (ids.has(rec.id)) throw new ImportError(`${LABEL[col]}有重複的 id「${rec.id}」`)
      ids.add(rec.id)
    }
    data[col] = list as never
  }
  return { version: SNAPSHOT_VERSION, settings: (raw.settings ?? null) as Settings | null, data }
}

const passes = (rec: unknown, rules: Record<string, Check>) => isObj(rec) && Object.entries(rules).every(([k, ok]) => ok(rec[k]))

/**
 * 載入時用：把儲存裡的設定逐欄修補成可用的值。
 * 舊版可能已寫入不完整的設定（例如缺級距陣列的薪資規則），
 * 格式不對的欄位改用預設值、清單只留下合格的項目，避免頁面白畫面。
 */
export function normalizeSettings(raw: unknown, defaults: Settings): Settings {
  if (!isObj(raw)) return defaults
  const out = { ...defaults } as Record<string, unknown>
  for (const [k, ok] of Object.entries(SETTINGS_RULES)) if (ok(raw[k])) out[k] = raw[k]
  for (const [k, rules] of Object.entries(SETTINGS_LISTS)) {
    if (Array.isArray(raw[k])) out[k] = (raw[k] as unknown[]).filter((x) => passes(x, rules))
  }
  const sal = { ...defaults.salary } as Record<string, unknown>
  if (isObj(raw.salary)) {
    for (const [k, ok] of Object.entries(SALARY_RULES)) if (ok(raw.salary[k])) sal[k] = raw.salary[k]
    for (const [k, rules] of Object.entries(SALARY_LISTS)) {
      if (Array.isArray(raw.salary[k])) sal[k] = (raw.salary[k] as unknown[]).filter((x) => passes(x, rules))
    }
  }
  out.salary = sal
  return out as Settings
}

// ---------------- 載入既存資料時的逐筆檢查 ----------------
// 舊版曾接受不完整的匯入，這些紀錄已經在使用者的儲存裡。
// 載入時逐筆檢查：完整的照用；只缺選填類欄位的補上安全預設值；
// 缺少識別或關鍵資料（例如學生沒有姓名、課程沒有日期）的先隔離，不讓單一紀錄弄壞整個頁面。

/** 缺少時可以安全補上的預設值；不在這裡的欄位（id、姓名、日期等）缺了就無法補 */
const FILL: Record<keyof Collections, (today: string) => Obj> = {
  students: (today) => ({ phone: '', pricePerLesson: 0, owner: 'self', tags: [], fields: {}, note: '', archived: false, createdAt: today }),
  lessons: () => ({ kind: 'lesson', status: 'scheduled', note: '' }),
  // 補 0 堂與「其他」類型：不會憑空增加學生的堂數
  payments: () => ({ method: 'transfer', kind: 'other', sessions: 0, note: '' }),
  leads: (today) => ({ phone: '', source: '其他', status: 'new', note: '', createdAt: today }),
  measurements: () => ({ note: '' }),
  workouts: () => ({ title: '', items: [], note: '' }),
  events: () => ({ kind: 'personal', note: '' }),
}

/**
 * 只補「缺少」的欄位；值存在但格式不對的不動，避免蓋掉使用者的資料。
 * 回傳補齊後的紀錄與補了哪些欄位，或第一個無法補齊的欄位。
 * 確認補齊時也用它：以儲存裡最新的紀錄重新判斷，不會用舊快照蓋掉之後的編輯。
 */
export function fillMissing(col: keyof Collections, raw: unknown, today: string): { doc: { id: string }; filled: string[] } | { bad: string } {
  if (!isObj(raw)) return { bad: 'id' }
  const defaults = FILL[col](today)
  const filled = Object.keys(defaults).filter((k) => raw[k] === undefined || raw[k] === null)
  const doc = { ...raw, ...Object.fromEntries(filled.map((k) => [k, defaults[k]])) }
  const bad = Object.entries(RULES[col]).find(([k, ok]) => !ok(doc[k]))
  return bad ? { bad: bad[0] } : { doc: doc as { id: string }, filled }
}

export type RepairedRecord = { col: keyof Collections; doc: { id: string }; filled: string[] }
export type BrokenRecord = { col: keyof Collections; raw: unknown; reason: string }
export type Triage = { data: Collections; repaired: RepairedRecord[]; broken: BrokenRecord[] }

export function triageCollections(input: Partial<Record<keyof Collections, unknown>>, today: string): Triage {
  const out: Triage = { data: emptyCollections(), repaired: [], broken: [] }
  for (const col of Object.keys(RULES) as (keyof Collections)[]) {
    const list = input[col]
    if (!Array.isArray(list)) continue
    list.forEach((raw, i) => {
      const where = `${LABEL[col]}第 ${i + 1} 筆`
      if (passes(raw, RULES[col])) {
        ;(out.data[col] as unknown[]).push(raw)
        return
      }
      if (!isObj(raw)) {
        out.broken.push({ col, raw, reason: `${where}不是物件` })
        return
      }
      const r = fillMissing(col, raw, today)
      if ('bad' in r) out.broken.push({ col, raw, reason: `${where}的「${fieldLabel(r.bad)}」欄位缺少或格式不對，無法自動補齊` })
      else {
        ;(out.data[col] as unknown[]).push(r.doc)
        if (r.filled.length) out.repaired.push({ col, doc: r.doc, filled: r.filled })
      }
    })
  }
  return out
}
