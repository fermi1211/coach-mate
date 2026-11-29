// 所有商業邏輯（堂數、薪資、統計）集中在這裡，頁面只負責顯示
import type { Collections, Lead, Lesson, LessonStatus, Payment, PaymentKind, PersonalEvent, Settings, Student } from './types'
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

export const BILLING_LABEL = { package: '包堂制', single: '單堂制', period: '期限制（包月）' } as const

/** 算業績（銷售）的收費類型：主約、加購、包月 */
export const SALES_KINDS: PaymentKind[] = ['package', 'addon', 'period']

/** 主約：買堂數的收費或包月；加購不算主約 */
export const isContract = (p: Payment) => (p.kind === 'package' && p.sessions > 0) || p.kind === 'period'

const byDate = (a: { date: string }, b: { date: string }) => a.date.localeCompare(b.date)

/** 合約在這天是否有效：包月看開始日～到期日；包堂看簽約日～到期日（沒有到期日就一直有效） */
export function covers(p: Payment, date: string) {
  const from = p.kind === 'period' ? (p.validFrom ?? p.date) : p.date
  return from <= date && (!p.validUntil || date <= p.validUntil)
}

/**
 * 某天的主約：在那天或之前簽、最後一筆。
 * activeOnly = true 時只看那天仍在效期內的合約（例如加購只能綁有效的主約）。
 */
export function contractOn(studentId: string, date: string, data: Collections, kinds: PaymentKind[] = ['package', 'period'], activeOnly = false) {
  return data.payments
    .filter((p) => p.studentId === studentId && p.date <= date && kinds.includes(p.kind) && isContract(p) && (!activeOnly || covers(p, date)))
    .sort(byDate)
    .at(-1)
}

/**
 * 一堂課的收入：依上課當天有效的合約單價計算，續約換單價後舊課不會被改算。
 * 包堂：金額 ÷ 堂數；包月：金額 ÷ 該期實際上的堂數；沒有合約就用學生資料上的每堂費用。
 */
export function lessonPrice(st: Student, date: string, data: Collections) {
  // 包月只在效期內套用；效期前、到期後的課改用當天其他有效合約或學生單價
  const c = data.payments
    .filter((p) => p.studentId === st.id && p.date <= date && isContract(p) && (p.kind !== 'period' || covers(p, date)))
    .sort(byDate)
    .at(-1)
  if (!c) return st.pricePerLesson
  if (c.kind === 'package') return c.amount / c.sessions
  const from = c.validFrom ?? c.date
  const to = c.validUntil ?? '9999-12-31'
  const n = data.lessons.filter((l) => l.studentId === st.id && consumes(l) && inRange(l.date, from, to)).length
  return n ? c.amount / n : st.pricePerLesson
}

/** 收費時依堂數自動算到期日（設定「每堂效期」為 0 時不算） */
export const expiryFor = (date: string, sessions: number, s: Settings) =>
  s.validityDays > 0 && sessions > 0 ? addDays(date, sessions * s.validityDays) : undefined

/** 包月的到期日：從開始日起算 n 個月的前一天，例如 1/15 起 1 個月 → 2/14 */
export function periodEnd(from: string, months: number) {
  const [y, m, d] = from.split('-').map(Number)
  const target = new Date(y, m - 1 + months, 1)
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  target.setDate(Math.min(d, last))
  const iso = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}`
  return addDays(iso, -1)
}

// ---------- 撞時段 ----------

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))

/** 日期＋時間換成絕對分鐘數，跨午夜的時段才比得出來 */
const absMin = (date: string, start: string) => {
  const [y, m, d] = date.split('-').map(Number)
  return Date.UTC(y, m - 1, d) / 60000 + toMin(start)
}

/**
 * 找出跟指定時段重疊的課與個人行程（已取消的課不算）；skip 是表單自己正在編輯的 ID。
 * 以完整的起訖日期時間比對：前一天 23:30 開始的 60 分鐘行程，會和隔天 00:15 的課相撞。
 */
export function findConflicts(dates: string[], start: string, duration: number, data: Collections, skip: Set<string>) {
  const ranges = dates.map((d) => {
    const a = absMin(d, start)
    return [a, a + duration] as const
  })
  // 只需要比對前後一天內的項目
  const near = new Set(dates.flatMap((d) => [addDays(d, -1), d, addDays(d, 1)]))
  const hit = (x: { id: string; date: string; start: string; duration: number }) => {
    if (skip.has(x.id) || !near.has(x.date)) return false
    const c = absMin(x.date, x.start)
    return ranges.some(([a, b]) => a < c + x.duration && c < b)
  }
  const order = (x: { date: string; start: string }, y: { date: string; start: string }) => (x.date + x.start).localeCompare(y.date + y.start)
  return {
    lessons: data.lessons.filter((l) => l.status !== 'cancelled' && hit(l)).sort(order),
    events: data.events.filter(hit).sort(order),
  }
}

export const EVENT_KIND_LABEL: Record<PersonalEvent['kind'], string> = { training: '自主訓練', personal: '私事' }

// ---------- 介紹 ----------

/** 這位學生介紹來的人數與他們帶來的收入 */
export function referralsOf(st: Student, data: Collections) {
  const list = data.students.filter((x) => x.referrerId === st.id)
  const ids = new Set(list.map((x) => x.id))
  return { list, income: sum(data.payments.filter((p) => ids.has(p.studentId)), (p) => p.amount) }
}

export type StudentStats = {
  purchased: number
  used: number
  remaining: number
  periodTotal: number
  renewals: number
  value: number
  /** 期限制：最新一期的到期日 */
  periodUntil?: string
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
  const contracts = pays.filter(isContract)
  const lastPeriod = pays.filter((p) => p.kind === 'period').sort(byDate).at(-1)
  const t = today()
  const past = usedLessons.map((l) => l.date).filter((d) => d <= t).sort()
  const future = lessons.filter((l) => l.status === 'scheduled' && l.date >= t).map((l) => l.date).sort()
  return {
    purchased,
    used,
    remaining,
    periodTotal,
    renewals: Math.max(0, contracts.length - 1),
    value: sum(pays, (p) => p.amount),
    periodUntil: lastPeriod ? (lastPeriod.validUntil ?? undefined) : undefined,
    lastLesson: past.at(-1),
    nextLesson: future[0],
    totalAttended: usedLessons.length + (st.priorLessons ?? 0),
  }
}

export type StudentGroup = 'active' | 'renew' | 'archived'

export function studentGroup(st: Student, stats: StudentStats, s: Settings): StudentGroup {
  if (st.archived) return 'archived'
  if (billingOf(st, s) === 'period') return stats.periodUntil && stats.periodUntil < today() ? 'renew' : 'active'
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
  const revenue = sum(lessons, (l) => lessonPrice(company.get(l.studentId!)!, l.date, data))
  const rate = tierRate(lessonCount, r)
  const lessonPay = r.mode === 'sales' ? 0 : revenue * rate

  const salesPays = data.payments.filter(
    (p) => company.has(p.studentId) && SALES_KINDS.includes(p.kind) && inRange(p.date, from, to),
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
        : sum(ls, (l) => (lessonPrice(self.get(l.studentId!)!, l.date, data) * v.costValue) / 100)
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
    .filter((st) => !st.archived && !st.substitute && billingOf(st, s) === 'package')
    .map((st) => ({ st, stats: studentStats(st, data, s) }))
    .filter((x) => x.stats.purchased > 0 && x.stats.remaining > 0 && x.stats.remaining <= s.lowRemaining)
    .sort((a, b) => a.stats.remaining - b.stats.remaining)
}

export function inactive(data: Collections, s: Settings) {
  const t = today()
  return data.students
    .filter((st) => !st.archived && !st.substitute)
    .map((st) => ({ st, stats: studentStats(st, data, s) }))
    .filter((x) => x.stats.lastLesson && !x.stats.nextLesson && daysBetween(x.stats.lastLesson, t) >= s.inactiveDays)
    .map((x) => ({ ...x, days: daysBetween(x.stats.lastLesson!, t) }))
    .sort((a, b) => b.days - a.days)
}

// ---------- 客群 ----------

export function distribution(all: Student[], s: Settings) {
  // 代課學生不是自己的客群
  const students = all.filter((x) => !x.substitute)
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
    .filter((st) => !st.archived && !st.substitute)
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

// ---------- 月度回顧 ----------

export const LESSON_STATUSES: LessonStatus[] = ['scheduled', 'attended', 'late', 'absent', 'deduct', 'cancelled']

export function monthReview(month: string, data: Collections, s: Settings) {
  const from = monthStart(month)
  const to = monthEnd(month)
  const ls = data.lessons.filter((l) => l.kind === 'lesson' && inRange(l.date, from, to))
  const byStatus = Object.fromEntries(LESSON_STATUSES.map((k) => [k, ls.filter((l) => l.status === k).length])) as Record<LessonStatus, number>
  const consumed = ls.filter(consumes)
  const pays = paymentsIn(data, from, to)
  const sales = pays.filter((p) => SALES_KINDS.includes(p.kind))
  // 每位學生的第一筆主約：之後的主約才算續約
  const firstContract = new Map<string, string>()
  for (const p of [...data.payments].filter(isContract).sort(byDate)) if (!firstContract.has(p.studentId)) firstContract.set(p.studentId, p.id)
  const contracts = sales.filter(isContract)
  const renewals = contracts.filter((p) => firstContract.get(p.studentId) !== p.id)
  const newStudents = data.students.filter((x) => inRange(x.createdAt, from, to))
  const settled = byStatus.attended + byStatus.late + byStatus.absent + byStatus.deduct
  const counts = new Map<string, number>()
  for (const l of consumed) counts.set(l.studentId!, (counts.get(l.studentId!) ?? 0) + 1)
  const top = [...counts]
    .map(([id, n]) => ({ st: data.students.find((x) => x.id === id), n }))
    .filter((x): x is { st: Student; n: number } => !!x.st)
    .sort((a, b) => b.n - a.n)
    .slice(0, 5)
  const th = takeHome(month, data, s)
  return {
    from,
    to,
    byStatus,
    lessonCount: consumed.length,
    hours: sum(consumed, (l) => l.duration) / 60,
    attendance: settled ? (byStatus.attended + byStatus.late) / settled : 0,
    activeStudents: counts.size,
    income: sum(pays, (p) => p.amount),
    payCount: pays.length,
    sales: sum(sales, (p) => p.amount),
    salesCount: sales.length,
    newContracts: contracts.length - renewals.length,
    renewals: renewals.length,
    addons: sales.filter((p) => p.kind === 'addon').length,
    newStudents,
    referred: newStudents.filter((x) => x.referrerId),
    assessments: data.lessons.filter((l) => l.kind === 'assessment' && l.status !== 'cancelled' && inRange(l.date, from, to)).length,
    events: data.events.filter((e) => inRange(e.date, from, to)).length,
    takeHome: th.total,
    top,
  }
}
