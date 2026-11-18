// 所有商業邏輯（堂數、薪資、統計）集中在這裡，頁面只負責顯示
import type { Collections, Lead, Lesson, LessonStatus, Settings, Student } from './types'
import { addDays, ageFrom, daysBetween, inRange, monthEnd, monthStart, sum, today } from './util'

export const STATUS_LABEL: Record<LessonStatus, string> = {
  scheduled: '已排定',
  attended: '已出席',
  late: '遲到',
  absent: '缺席',
  deduct: '扣課',
  cancelled: '已取消',
}

/** 會扣堂數、也會計薪的狀態 */
export const CONSUMES: LessonStatus[] = ['attended', 'late', 'deduct']

export const consumes = (l: Lesson) => l.kind === 'lesson' && CONSUMES.includes(l.status)

/** 一堂課扣幾堂（設定「照時數扣堂」時依長度換算） */
export const creditsOf = (l: Lesson, s: Settings) =>
  s.minutesPerCredit > 0 ? Math.round((l.duration / s.minutesPerCredit) * 100) / 100 : 1

export const billingOf = (st: Student, s: Settings) => st.billing ?? s.billingDefault

export type StudentStats = {
  purchased: number
  used: number
  remaining: number
  periodTotal: number
  renewals: number
  value: number
  lastLesson?: string
  nextLesson?: string
  totalAttended: number
}

export function studentStats(st: Student, data: Collections, s: Settings): StudentStats {
  const pays = data.payments.filter((p) => p.studentId === st.id)
  const lessons = data.lessons.filter((l) => l.studentId === st.id && l.kind === 'lesson')
  const purchased = sum(pays, (p) => p.sessions)
  const usedLessons = lessons.filter(consumes)
  const used = sum(usedLessons, (l) => creditsOf(l, s))
  const remaining = Math.round((purchased - used) * 100) / 100
  const packages = pays.filter((p) => p.kind === 'package' && p.sessions > 0).sort((a, b) => a.date.localeCompare(b.date))
  const latest = packages.at(-1)
  const usedSinceLatest = latest ? sum(usedLessons.filter((l) => l.date >= latest.date), (l) => creditsOf(l, s)) : used
  const periodTotal = Math.max(remaining + usedSinceLatest, remaining)
  const t = today()
  const past = usedLessons.map((l) => l.date).filter((d) => d <= t).sort()
  const future = lessons.filter((l) => l.status === 'scheduled' && l.date >= t).map((l) => l.date).sort()
  return {
    purchased,
    used,
    remaining,
    periodTotal,
    renewals: Math.max(0, packages.length - 1),
    value: sum(pays, (p) => p.amount),
    lastLesson: past.at(-1),
    nextLesson: future[0],
    totalAttended: usedLessons.length + (st.priorLessons ?? 0),
  }
}

export type StudentGroup = 'active' | 'renew' | 'archived'

export function studentGroup(st: Student, stats: StudentStats, s: Settings): StudentGroup {
  if (st.archived) return 'archived'
  if (billingOf(st, s) === 'package' && stats.purchased > 0 && stats.remaining <= 0) return 'renew'
  return 'active'
}

// ---------- 薪資 ----------

export type Salary = {
  lessonCount: number
  revenue: number
  rate: number
  lessonPay: number
  sales: number
  salesCount: number
  bonus: number
  bonusLabel: string
  base: number
  baseNote: string
  total: number
  nextTier?: { min: number; rate: number }
  nextSalesTier?: { need: number; label: string }
}

const tierRate = (count: number, r: Settings['salary']) => {
  const tiers = [...r.lessonTiers].sort((a, b) => b.min - a.min)
  return (tiers.find((t) => count >= t.min)?.rate ?? r.baseRate) / 100
}

const salesBonus = (sales: number, r: Settings['salary']) => {
  const tiers = [...r.salesTiers].sort((a, b) => b.min - a.min)
  const t = tiers.find((x) => sales >= x.min)
  if (!t) return { bonus: (sales * r.salesRate) / 100, label: `簽約抽成 ${r.salesRate}%` }
  return t.kind === 'rate'
    ? { bonus: (sales * t.value) / 100, label: `滿 ${t.min.toLocaleString()} 抽 ${t.value}%` }
    : { bonus: t.value, label: `滿 ${t.min.toLocaleString()} 給 ${t.value.toLocaleString()}` }
}

/**
 * 公司教練薪資試算（只算 owner = company 的學生）。
 * includeScheduled = true 時把當月還沒上的課也算進去（「這個月排完」）。
 */
export function salaryFor(month: string, data: Collections, s: Settings, includeScheduled = false): Salary {
  const r = s.salary
  const from = monthStart(month)
  const to = monthEnd(month)
  const company = new Map(data.students.filter((x) => x.owner === 'company').map((x) => [x.id, x]))
  const lessons = data.lessons.filter(
    (l) =>
      l.kind === 'lesson' &&
      l.studentId &&
      company.has(l.studentId) &&
      inRange(l.date, from, to) &&
      (consumes(l) || (includeScheduled && l.status === 'scheduled')),
  )
  const lessonCount = lessons.length
  const revenue = sum(lessons, (l) => company.get(l.studentId!)!.pricePerLesson)
  const rate = tierRate(lessonCount, r)
  const lessonPay = r.mode === 'sales' ? 0 : revenue * rate

  const salesPays = data.payments.filter(
    (p) => company.has(p.studentId) && p.kind === 'package' && inRange(p.date, from, to),
  )
  const sales = sum(salesPays, (p) => p.amount)
  const sb = r.mode === 'lesson' ? { bonus: 0, label: '' } : salesBonus(sales, r)

  const commission = lessonPay + sb.bonus
  let base = r.baseSalary
  let baseNote = '底薪＋抽成'
  let total = base + commission
  if (r.baseMode === 'dropAfter') {
    if (lessonCount >= r.baseThreshold) {
      base = 0
      baseNote = `滿 ${r.baseThreshold} 堂，底薪取消只算抽成`
    } else baseNote = `還沒滿 ${r.baseThreshold} 堂（目前 ${lessonCount} 堂），底薪照給`
    total = base + commission
  } else if (r.baseMode === 'max') {
    total = Math.max(r.baseSalary, commission)
    baseNote = commission >= r.baseSalary ? '抽成高於底薪，領抽成' : '抽成低於底薪，領底薪'
    base = total - commission
  }

  const nextTier = [...r.lessonTiers].sort((a, b) => a.min - b.min).find((t) => t.min > lessonCount)
  const nt = [...r.salesTiers].sort((a, b) => a.min - b.min).find((t) => t.min > sales)
  return {
    lessonCount,
    revenue,
    rate,
    lessonPay,
    sales,
    salesCount: salesPays.length,
    bonus: sb.bonus,
    bonusLabel: sb.label,
    base,
    baseNote,
    total: data.students.some((x) => x.owner === 'company') || r.baseSalary ? total : 0,
    nextTier,
    nextSalesTier: nt && {
      need: nt.min - sales,
      label: nt.kind === 'rate' ? `抽 ${nt.value}%` : `給 $${nt.value.toLocaleString()}`,
    },
  }
}

// ---------- 自己接案：場地成本 ----------

export function venueCosts(month: string, data: Collections, s: Settings) {
  const from = monthStart(month)
  const to = monthEnd(month)
  const self = new Map(data.students.filter((x) => x.owner === 'self').map((x) => [x.id, x]))
  const lessons = data.lessons.filter(
    (l) =>
      l.kind === 'lesson' &&
      l.studentId &&
      self.has(l.studentId) &&
      inRange(l.date, from, to) &&
      (consumes(l) || l.status === 'absent'),
  )
  const rows = s.venues.map((v) => {
    const ls = lessons.filter((l) => l.venueId === v.id)
    const cost =
      v.costType === 'perLesson'
        ? ls.length * v.costValue
        : sum(ls, (l) => (self.get(l.studentId!)!.pricePerLesson * v.costValue) / 100)
    return { venue: v, count: ls.length, cost }
  })
  return { rows: rows.filter((r) => r.count > 0), total: sum(rows, (r) => r.cost), count: lessons.length }
}

export const paymentsIn = (data: Collections, from: string, to: string) =>
  data.payments.filter((p) => inRange(p.date, from, to))

/** 本月實拿：公司薪資 + 自己接案的收入扣場地成本 */
export function takeHome(month: string, data: Collections, s: Settings) {
  const sal = salaryFor(month, data, s)
  const selfIds = new Set(data.students.filter((x) => x.owner === 'self').map((x) => x.id))
  const selfIncome = sum(
    paymentsIn(data, monthStart(month), monthEnd(month)).filter((p) => selfIds.has(p.studentId)),
    (p) => p.amount,
  )
  const vc = venueCosts(month, data, s)
  return { salary: sal, selfIncome, venueCost: vc.total, total: sal.total + selfIncome - vc.total }
}

// ---------- 名單 / 成交率 ----------

export const LEAD_STATUS_LABEL: Record<Lead['status'], string> = {
  new: '待聯繫',
  contacted: '已聯繫',
  assessed: '檢測過待追蹤',
  converted: '已轉正式',
  declined: '已婉拒',
}

export const LEAD_SOURCES = ['網路', '介紹', '公司名單', '路過', '其他']

export function conversion(leads: Lead[]) {
  const won = leads.filter((l) => l.status === 'converted').length
  return { won, total: leads.length, rate: leads.length ? won / leads.length : 0 }
}

// ---------- 提醒 ----------

export function lowRemaining(data: Collections, s: Settings) {
  return data.students
    .filter((st) => !st.archived && billingOf(st, s) === 'package')
    .map((st) => ({ st, stats: studentStats(st, data, s) }))
    .filter((x) => x.stats.purchased > 0 && x.stats.remaining > 0 && x.stats.remaining <= s.lowRemaining)
    .sort((a, b) => a.stats.remaining - b.stats.remaining)
}

export function inactive(data: Collections, s: Settings) {
  const t = today()
  return data.students
    .filter((st) => !st.archived)
    .map((st) => ({ st, stats: studentStats(st, data, s) }))
    .filter((x) => x.stats.lastLesson && !x.stats.nextLesson && daysBetween(x.stats.lastLesson, t) >= s.inactiveDays)
    .map((x) => ({ ...x, days: daysBetween(x.stats.lastLesson!, t) }))
    .sort((a, b) => b.days - a.days)
}

// ---------- 客群 ----------

export function distribution(students: Student[], s: Settings) {
  const out: { title: string; rows: { label: string; count: number }[] }[] = []
  const total = students.length
  const birthField = s.customFields.find((f) => f.type === 'date' && /生日/.test(f.name))
  const ageField = s.customFields.find((f) => f.type === 'number' && /年齡/.test(f.name))
  if (birthField || ageField) {
    const buckets: [string, number, number][] = [
      ['18 歲以下', 0, 17],
      ['18-25 歲', 18, 25],
      ['26-35 歲', 26, 35],
      ['36-45 歲', 36, 45],
      ['46-55 歲', 46, 55],
      ['56 歲以上', 56, 200],
    ]
    const ages = students
      .map((st) => {
        const b = birthField && st.fields[birthField.id]
        if (b) return ageFrom(b)
        const a = ageField && Number(st.fields[ageField.id])
        return a || null
      })
      .filter((a): a is number => a !== null)
    out.push({
      title: '年齡分佈',
      rows: buckets.map(([label, lo, hi]) => ({ label, count: ages.filter((a) => a >= lo && a <= hi).length })).filter((r) => r.count),
    })
  }
  for (const f of s.customFields.filter((f) => f.type === 'select' || f.type === 'text')) {
    const counts = new Map<string, number>()
    for (const st of students) {
      const v = st.fields[f.id]?.trim()
      if (v) counts.set(v, (counts.get(v) ?? 0) + 1)
    }
    if (counts.size)
      out.push({
        title: `${f.name}分佈`,
        rows: [...counts].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count),
      })
  }
  return { groups: out, total }
}

// ---------- 排行榜 ----------

export type RankKind = 'lessons' | 'spend' | 'attendance' | 'bought'

export function ranking(kind: RankKind, from: string, to: string, data: Collections, includeZero: boolean) {
  const rows = data.students
    .filter((st) => !st.archived)
    .map((st) => {
      const ls = data.lessons.filter((l) => l.studentId === st.id && l.kind === 'lesson' && inRange(l.date, from, to) && l.date <= today())
      const ps = data.payments.filter((p) => p.studentId === st.id && inRange(p.date, from, to))
      let value = 0
      let display = ''
      if (kind === 'lessons') {
        value = ls.filter(consumes).length
        display = `${value} 堂`
      } else if (kind === 'spend') {
        value = sum(ps, (p) => p.amount)
        display = `$${value.toLocaleString()}`
      } else if (kind === 'bought') {
        value = sum(ps, (p) => p.sessions)
        display = `${value} 堂`
      } else {
        const done = ls.filter((l) => l.status !== 'scheduled' && l.status !== 'cancelled')
        value = done.length ? ls.filter(consumes).length / done.length : 0
        display = done.length ? `${Math.round(value * 100)}%（${done.length} 堂）` : '—'
      }
      return { st, value, display }
    })
  return rows.filter((r) => includeZero || r.value > 0).sort((a, b) => b.value - a.value)
}

// ---------- 年度 ----------

export function yearly(year: number, data: Collections, s: Settings) {
  const months = Array.from({ length: 12 }, (_, i) => {
    const m = `${year}-${String(i + 1).padStart(2, '0')}-01`
    const to = monthEnd(m)
    const lessons = data.lessons.filter((l) => consumes(l) && inRange(l.date, m, to)).length
    const income = sum(paymentsIn(data, m, to), (p) => p.amount)
    // 沒有任何課的月份（還沒開始用）不算底薪，免得年度比較被灌水
    const salary = lessons ? salaryFor(m, data, s).total : 0
    return { month: i + 1, lessons, income, salary }
  })
  return months
}

export const weekOf = (d: string) => Array.from({ length: 7 }, (_, i) => addDays(d, i))
