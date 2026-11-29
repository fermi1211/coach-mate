// 日期一律用本地時區的 YYYY-MM-DD 字串，避免時區位移

export const pad = (n: number) => String(n).padStart(2, '0')

export const toISO = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

export const parseISO = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export const today = () => toISO(new Date())

/**
 * 是否為真的存在的日曆日期（YYYY-MM-DD）。
 * 只看格式會讓 2026-02-30、2025-13-01 這類不存在的日期通過，日期輸入框卻顯示空白。
 */
export const isCalendarDate = (v: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const dt = new Date(Date.UTC(y, mo - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d
}

export const addDays = (s: string, n: number) => {
  const d = parseISO(s)
  d.setDate(d.getDate() + n)
  return toISO(d)
}

export const addMonths = (s: string, n: number) => {
  const d = parseISO(s)
  d.setDate(1)
  d.setMonth(d.getMonth() + n)
  return toISO(d)
}

/** 週一為一週的開始 */
export const weekStart = (s: string) => {
  const d = parseISO(s)
  const dow = (d.getDay() + 6) % 7
  return addDays(s, -dow)
}

export const monthStart = (s: string) => s.slice(0, 8) + '01'
export const monthEnd = (s: string) => addDays(addMonths(monthStart(s), 1), -1)
export const monthKey = (s: string) => s.slice(0, 7)

export const daysBetween = (a: string, b: string) =>
  Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / 86400000)

export const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日']

export const weekdayOf = (s: string) => WEEKDAYS[(parseISO(s).getDay() + 6) % 7]

export const fmtDateLong = (s: string) => {
  const d = parseISO(s)
  return `${d.getMonth() + 1}月${d.getDate()}日 星期${weekdayOf(s)}`
}

export const fmtMD = (s: string) => `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}`

export const money = (n: number) => '$' + Math.round(n).toLocaleString('en-US')

export const pct = (n: number) => `${Math.round(n * 100)}%`

export const endTime = (start: string, minutes: number) => {
  const [h, m] = start.split(':').map(Number)
  const t = h * 60 + m + minutes
  return `${pad(Math.floor(t / 60) % 24)}:${pad(t % 60)}`
}

export const fmtDuration = (m: number) => {
  const h = m / 60
  return Number.isInteger(h) || Number.isInteger(h * 2) ? `${h} 小時` : `${m} 分鐘`
}

export const uid = () =>
  globalThis.crypto?.randomUUID?.().replace(/-/g, '').slice(0, 16) ??
  Math.random().toString(36).slice(2) + Date.now().toString(36)

export const inRange = (d: string, from: string, to: string) => d >= from && d <= to

export const sum = <T,>(arr: T[], f: (x: T) => number) => arr.reduce((a, x) => a + f(x), 0)

export const ageFrom = (birth: string, ref = today()) => {
  const b = parseISO(birth)
  const r = parseISO(ref)
  let age = r.getFullYear() - b.getFullYear()
  if (r.getMonth() < b.getMonth() || (r.getMonth() === b.getMonth() && r.getDate() < b.getDate())) age--
  return age
}

export type Period = 'month' | 'lastMonth' | 'year' | 'all' | 'custom'

export const periodRange = (p: Period, custom?: [string, string]): [string, string] => {
  const t = today()
  switch (p) {
    case 'month':
      return [monthStart(t), monthEnd(t)]
    case 'lastMonth': {
      const s = addMonths(monthStart(t), -1)
      return [s, monthEnd(s)]
    }
    case 'year':
      return [t.slice(0, 4) + '-01-01', t.slice(0, 4) + '-12-31']
    case 'custom':
      return custom ?? [monthStart(t), monthEnd(t)]
    default:
      return ['0000-01-01', '9999-12-31']
  }
}

export const PERIOD_LABELS: Record<Period, string> = {
  month: '本月',
  lastMonth: '上月',
  year: '今年',
  all: '全部',
  custom: '自訂',
}
