// 舊版資料的欄位移轉
//
// 舊版在設定從未儲存時，內建欄位每次載入都會換新 ID，學生填的值就對不上了。
// 這裡只自動對應「看值就能確定是哪個欄位」的資料；無法判斷的放進 legacyFields，
// 由使用者在學生編輯畫面選擇要歸到哪個欄位。原始的欄位 ID 與值都保留。
import type { CustomField, Student } from './types'
import { isCalendarDate } from './util'

export const DEFAULT_FIELD_IDS = { gender: 'cf-gender', birthday: 'cf-birthday', job: 'cf-job' } as const
type DefaultFieldId = (typeof DEFAULT_FIELD_IDS)[keyof typeof DEFAULT_FIELD_IDS]

const DEFAULT_IDS = new Set<string>(Object.values(DEFAULT_FIELD_IDS))
// 必須是日曆上真的存在的日期，2026-02-30 這種只是長得像日期的值不算
const isDate = isCalendarDate

/**
 * 判斷舊值屬於哪個內建欄位；無法確定就回傳 null。
 * 「其他」同時是性別的選項，也可能是職業的文字，所以不自動判斷。
 */
export function classifyLegacy(v: string): DefaultFieldId | null {
  if (v === '男' || v === '女') return DEFAULT_FIELD_IDS.gender
  if (isDate(v)) return DEFAULT_FIELD_IDS.birthday
  // 長得像日期卻不存在（例如 2026-02-30）：可能是打錯的生日，不自動當成職業文字
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return null
  if (v === '其他') return null
  return DEFAULT_FIELD_IDS.job
}

const orphansOf = (st: Student, known: Set<string>) =>
  Object.entries(st.fields ?? {}).filter(([k, v]) => !known.has(k) && !DEFAULT_IDS.has(k) && v)

/**
 * 設定從未儲存（null）時呼叫：把能確定的舊值對回固定 ID。
 * 同一位學生有兩個舊值對到同一個欄位時，兩個都不自動對應，改由使用者確認。
 */
export function recoverOrphanFields(students: Student[]): Student[] {
  return students.map((st) => {
    const orphans = orphansOf(st, new Set())
    if (!orphans.length) return st
    const count = new Map<string, number>()
    for (const [, v] of orphans) {
      const t = classifyLegacy(v)
      if (t) count.set(t, (count.get(t) ?? 0) + 1)
    }
    const fields = { ...st.fields }
    const legacyFields = { ...(st.legacyFields ?? {}) }
    for (const [k, v] of orphans) {
      const t = classifyLegacy(v)
      if (t && count.get(t) === 1 && !fields[t]) fields[t] = v
      else if (!(t && fields[t] === v)) legacyFields[k] = v
    }
    return { ...st, fields, legacyFields: Object.keys(legacyFields).length ? legacyFields : undefined }
  })
}

/**
 * 每次載入都檢查，回傳有變動的學生：
 * 1. 不屬於任何現有欄位、且無法判斷的舊值，若還沒列入 legacyFields 就補進去
 *    （涵蓋舊版移轉時把「其他」直接填成性別的資料）。
 * 2. 日期、數字欄位裡格式不符的值（例如上一版允許把「其他」放進生日），
 *    從欄位移回 legacyFields 讓使用者重新分配；值本身不會遺失。
 */
export function flagAmbiguousFields(students: Student[], customFields: CustomField[]): Student[] {
  const known = new Set(customFields.map((f) => f.id))
  const strict = customFields.filter((f) => f.type === 'date' || f.type === 'number')
  const changed: Student[] = []
  for (const st of students) {
    const add = orphansOf(st, known).filter(([k, v]) => classifyLegacy(v) === null && !(st.legacyFields && k in st.legacyFields))
    const misfit = strict.filter((cf) => st.fields?.[cf.id] && !fitsField(cf, st.fields[cf.id]))
    if (!add.length && !misfit.length) continue
    const fields = { ...st.fields }
    const legacyFields = { ...(st.legacyFields ?? {}), ...Object.fromEntries(add) }
    for (const cf of misfit) {
      legacyFields[cf.id] = fields[cf.id]
      delete fields[cf.id]
    }
    changed.push({ ...st, fields, legacyFields })
  }
  return changed
}

/** 這個值能不能放進該欄位：日期要是 YYYY-MM-DD、數字要能轉成數字、單選要是選項之一 */
export function fitsField(cf: CustomField, v: string): boolean {
  switch (cf.type) {
    case 'date':
      return isDate(v)
    case 'number':
      return v.trim() !== '' && Number.isFinite(Number(v))
    case 'select':
      return cf.options.includes(v)
    default:
      return true
  }
}

/**
 * 使用者決定一筆待確認的舊值：歸到 target 欄位，或 target 為 null 表示捨棄。
 * 目標欄位格式不相容時回傳 null，待確認項目保持原樣。
 * 若其他內建欄位當初被自動填了同一個值（例如性別「其他」），會一併清除。
 */
export function resolveLegacyField(st: Student, key: string, target: CustomField | null): Student | null {
  const v = st.legacyFields?.[key] ?? ''
  if (target && !fitsField(target, v)) return null
  const fields = { ...st.fields }
  delete fields[key]
  if (target) {
    for (const id of DEFAULT_IDS) if (id !== target.id && fields[id] === v) delete fields[id]
    fields[target.id] = v
  }
  const legacyFields = { ...(st.legacyFields ?? {}) }
  delete legacyFields[key]
  return { ...st, fields, legacyFields: Object.keys(legacyFields).length ? legacyFields : undefined }
}
