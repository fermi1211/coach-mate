// 備份檔驗證：檔案匯入與貼上文字共用，通過驗證才會取代現有資料
import type { Collections, Settings, Snapshot } from './types'

export const SNAPSHOT_VERSION = 1

type Obj = Record<string, unknown>
type Check = (v: unknown) => boolean

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const str: Check = (v) => typeof v === 'string'
const nonEmpty: Check = (v) => typeof v === 'string' && v.trim() !== ''
const numb: Check = (v) => typeof v === 'number' && Number.isFinite(v)
const bool: Check = (v) => typeof v === 'boolean'
const date: Check = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
const time: Check = (v) => typeof v === 'string' && /^\d{2}:\d{2}$/.test(v)
const oneOf = (...xs: string[]): Check => (v) => typeof v === 'string' && xs.includes(v)
const opt = (c: Check): Check => (v) => v === undefined || v === null || c(v)
const strArr: Check = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string')
const strMap: Check = (v) => isObj(v) && Object.values(v).every((x) => typeof x === 'string')

const LABEL: Record<keyof Collections, string> = { students: '學生', lessons: '課程', payments: '收費', leads: '名單' }

const RULES: Record<keyof Collections, Record<string, Check>> = {
  students: {
    id: nonEmpty, name: nonEmpty, phone: str, pricePerLesson: numb, billing: opt(oneOf('package', 'single')),
    owner: oneOf('self', 'company'), tags: strArr, fields: strMap, expiresOn: opt(date), note: str,
    archived: bool, priorLessons: opt(numb), createdAt: date,
  },
  lessons: {
    id: nonEmpty, kind: oneOf('lesson', 'assessment'), studentId: opt(str), leadId: opt(str), date, start: time,
    duration: numb, venueId: opt(str), status: oneOf('scheduled', 'attended', 'late', 'absent', 'deduct', 'cancelled'),
    note: str, seriesId: opt(str),
  },
  payments: {
    id: nonEmpty, studentId: nonEmpty, date, amount: numb, method: oneOf('cash', 'transfer', 'card'),
    kind: oneOf('package', 'single', 'deposit', 'other'), sessions: numb, note: str,
  },
  leads: {
    id: nonEmpty, name: nonEmpty, phone: str, source: str,
    status: oneOf('new', 'contacted', 'assessed', 'converted', 'declined'),
    assessmentResult: opt(oneOf('won', 'lost', 'again')), note: str, createdAt: date, studentId: opt(str),
  },
}

const SETTINGS_RULES: Record<string, Check> = {
  workType: oneOf('self', 'company'), role: oneOf('club', 'freelance'), billingDefault: oneOf('package', 'single'),
  defaultDuration: numb, minutesPerCredit: numb, lowRemaining: numb, inactiveDays: numb,
  theme: oneOf('system', 'light', 'dark'),
}
const SETTINGS_LISTS: Record<string, Record<string, Check>> = {
  venues: { id: nonEmpty, name: str, address: str, costType: oneOf('perLesson', 'percent'), costValue: numb },
  customFields: { id: nonEmpty, name: str, type: oneOf('text', 'number', 'date', 'select'), options: strArr },
  plans: { id: nonEmpty, name: str, sessions: numb, total: numb },
  tags: { id: nonEmpty, name: str, color: str },
}

export class ImportError extends Error {}

function checkRecord(rec: unknown, rules: Record<string, Check>, where: string) {
  if (!isObj(rec)) throw new ImportError(`${where}不是物件`)
  for (const [k, ok] of Object.entries(rules)) {
    if (!ok(rec[k])) throw new ImportError(`${where}的「${k}」欄位缺少或格式不對`)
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
  if ('salary' in s && !isObj(s.salary)) throw new ImportError('設定的「salary」必須是物件')
}

/** 驗證並整理備份內容；任何一項不合格就丟出 ImportError，不會動到現有資料 */
export function parseSnapshot(raw: unknown): Snapshot {
  if (!isObj(raw)) throw new ImportError('備份內容必須是 JSON 物件')
  if (raw.version !== SNAPSHOT_VERSION) throw new ImportError(`不支援的備份版本（${String(raw.version ?? '缺少')}），目前只支援第 ${SNAPSHOT_VERSION} 版`)
  if (!isObj(raw.data)) throw new ImportError('缺少 data 物件，這不是教練小幫手的備份')
  checkSettings(raw.settings)
  const data: Collections = { students: [], lessons: [], payments: [], leads: [] }
  for (const col of Object.keys(RULES) as (keyof Collections)[]) {
    const list = raw.data[col]
    if (list === undefined) continue
    if (!Array.isArray(list)) throw new ImportError(`data.${col}（${LABEL[col]}）必須是陣列`)
    list.forEach((rec, i) => checkRecord(rec, RULES[col], `${LABEL[col]}第 ${i + 1} 筆`))
    const ids = new Set<string>()
    for (const rec of list as { id: string }[]) {
      if (ids.has(rec.id)) throw new ImportError(`${LABEL[col]}有重複的 id「${rec.id}」`)
      ids.add(rec.id)
    }
    data[col] = list as never
  }
  return { version: SNAPSHOT_VERSION, settings: (raw.settings ?? null) as Settings | null, data }
}
