// 示範資料：12 位學生、半年的課、9 筆名單
import { defaultSettings } from './store'
import type { Lead, Lesson, LessonStatus, Payment, Settings, Snapshot, Student } from './types'
import { addDays, addMonths, today, uid, weekStart } from './util'

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }
}

export function buildDemo(): Snapshot {
  const r = rng(42)
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)]
  const t = today()

  const base = defaultSettings()
  const [gender, birth, job] = base.customFields
  const tags = [
    { id: uid(), name: '減脂', color: '#e5484d' },
    { id: uid(), name: '康復', color: '#30a46c' },
    { id: uid(), name: 'VIP', color: '#f5a524' },
    { id: uid(), name: '備賽', color: '#8e4ec6' },
  ]
  const venues = [
    { id: uid(), name: '大安館', address: '台北市大安區復興南路一段', costType: 'perLesson' as const, costValue: 300 },
    { id: uid(), name: '信義館', address: '台北市信義區松仁路', costType: 'percent' as const, costValue: 20 },
  ]
  const settings: Settings = {
    ...base,
    workType: 'company',
    role: 'club',
    venues,
    tags,
    defaultDuration: 60,
    salary: {
      mode: 'both',
      baseRate: 50,
      lessonTiers: [
        { min: 40, rate: 55 },
        { min: 60, rate: 60 },
      ],
      salesRate: 10,
      salesTiers: [
        { min: 60000, kind: 'rate', value: 12 },
        { min: 100000, kind: 'fixed', value: 5000 },
      ],
      baseSalary: 28000,
      baseMode: 'dropAfter',
      baseThreshold: 40,
    },
  }

  const people: [string, string, number, number, string[], 'self' | 'company'][] = [
    ['王柏翰', '男', 1000, 30, ['備賽'], 'company'],
    ['吳孟儒', '女', 1000, 34, ['減脂'], 'company'],
    ['李思穎', '女', 1300, 28, [], 'company'],
    ['林佳蓉', '女', 1100, 41, ['減脂'], 'self'],
    ['張家豪', '男', 950, 38, ['VIP'], 'company'],
    ['許雅筑', '女', 1500, 25, ['減脂'], 'self'],
    ['陳彥廷', '男', 1000, 33, ['備賽', 'VIP'], 'company'],
    ['黃郁婷', '女', 1200, 47, ['康復'], 'self'],
    ['鄭博文', '男', 1000, 52, [], 'company'],
    ['簡若涵', '女', 1200, 29, ['減脂'], 'self'],
    ['劉宜靜', '女', 1000, 36, ['康復'], 'company'],
    ['周冠宇', '男', 1100, 31, [], 'company'],
  ]
  const jobs = ['工程師', '業務', '護理師', '老師', '自由業', '行銷', '設計師', '會計師']
  const tagId = (n: string) => tags.find((x) => x.name === n)!.id

  const start = addMonths(t, -5)
  const students: Student[] = []
  const lessons: Lesson[] = []
  const payments: Payment[] = []

  people.forEach(([name, g, price, age, tg, owner], i) => {
    const id = uid()
    const by = new Date().getFullYear() - age
    students.push({
      id,
      name,
      phone: `09${String(10000000 + Math.floor(r() * 89999999))}`,
      pricePerLesson: price,
      billing: name === '許雅筑' ? 'single' : undefined,
      owner,
      tags: tg.map(tagId),
      fields: { [gender.id]: g, [birth.id]: `${by}-0${1 + (i % 9)}-1${i % 9}`, [job.id]: jobs[i % jobs.length] },
      note: '',
      archived: name === '周冠宇',
      createdAt: start,
    })
    const single = name === '許雅筑'
    const perWeek = name === '鄭博文' || name === '簡若涵' ? 1 : 2
    const stopAt = name === '簡若涵' ? addDays(t, -40) : name === '鄭博文' ? addDays(t, -19) : name === '周冠宇' ? addMonths(t, -2) : addDays(t, 21)
    const venue = venues[i % 2].id
    const hour = 7 + (i % 12)
    const pkg = name === '張家豪' ? 30 : [0, 6].includes(i) ? 20 : 10
    let balance = 0
    let first = true
    let d = weekStart(start)
    while (d <= stopAt) {
      for (let k = 0; k < perWeek; k++) {
        const date = addDays(d, k * 3 + (i % 2))
        if (date < start || date > stopAt) continue
        const past = date < t
        if (!single && balance <= 0 && past) {
          payments.push({
            id: uid(),
            studentId: id,
            date: addDays(date, -1) < t ? addDays(date, -1) : t,
            amount: pkg * price * (pkg >= 20 ? 1 : 1.1),
            method: pick(['cash', 'transfer', 'transfer', 'card']),
            kind: 'package',
            sessions: pkg,
            note: first ? '首次購買' : `續約 ${pkg} 堂`,
          })
          balance += pkg
          first = false
        }
        let status: LessonStatus = 'scheduled'
        if (past) {
          const x = r()
          status = x < 0.84 ? 'attended' : x < 0.9 ? 'late' : x < 0.94 ? 'absent' : x < 0.97 ? 'deduct' : 'cancelled'
        }
        if (['attended', 'late', 'deduct'].includes(status)) balance--
        if (single && status !== 'cancelled' && status !== 'scheduled')
          payments.push({ id: uid(), studentId: id, date, amount: price, method: 'transfer', kind: 'single', sessions: 1, note: '' })
        lessons.push({
          id: uid(),
          kind: 'lesson',
          studentId: id,
          date,
          start: `${String(hour).padStart(2, '0')}:00`,
          duration: name === '林佳蓉' ? 90 : 60,
          venueId: venue,
          status,
          note: '',
        })
      }
      d = addDays(d, 7)
    }
  })
  // 保證「今天」有課，總覽看起來比較完整
  const lin = students.find((s) => s.name === '林佳蓉')!
  const chen = students.find((s) => s.name === '陳彥廷')!
  for (const [st, start, dur, v] of [[lin, '09:00', 90, 0], [chen, '11:00', 60, 1]] as const)
    if (!lessons.some((l) => l.studentId === st.id && l.date === t))
      lessons.push({ id: uid(), kind: 'lesson', studentId: st.id, date: t, start, duration: dur, venueId: venues[v].id, status: 'scheduled', note: '' })

  const leadRows: [string, string, Lead['status'], string][] = [
    ['周子瑜', '介紹', 'new', ''],
    ['何柏叡', '網路', 'assessed', ''],
    ['蔡沐恩', '公司名單', 'contacted', '等對方回訊息'],
    ['鄭雅文', '路過', 'converted', ''],
    ['謝定澄', '網路', 'new', ''],
    ['曾苡宸', '介紹', 'converted', ''],
    ['高子萱', '公司名單', 'converted', ''],
    ['羅振宇', '公司名單', 'declined', '預算不夠，明年再說'],
    ['邱品妍', '網路', 'contacted', ''],
  ]
  const leads: Lead[] = leadRows.map(([name, source, status, note], i) => ({
    id: uid(),
    name,
    phone: '',
    source,
    status,
    note,
    createdAt: addDays(t, -10 - i * 15),
    assessmentResult: status === 'converted' ? 'won' : status === 'declined' ? 'lost' : undefined,
  }))
  const he = leads[1]
  lessons.push({ id: uid(), kind: 'assessment', leadId: he.id, date: addDays(t, -2), start: '12:30', duration: 60, venueId: venues[0].id, status: 'attended', note: '' })
  lessons.push({ id: uid(), kind: 'assessment', leadId: leads[4].id, date: addDays(t, 2), start: '18:00', duration: 60, venueId: venues[1].id, status: 'scheduled', note: '' })

  return { version: 1, settings, data: { students, lessons, payments, leads } }
}
