// 資料模型：網頁版與未來 iOS 版共用同一份 JSON 結構

export type ID = string

export type Tag = { id: ID; name: string; color: string }

export type CustomField = {
  id: ID
  name: string
  type: 'text' | 'number' | 'date' | 'select'
  options: string[]
}

export type Venue = {
  id: ID
  name: string
  address: string
  /** 自己接案時的場地成本：每堂固定金額或抽課程收入 % */
  costType: 'perLesson' | 'percent'
  costValue: number
}

export type Plan = { id: ID; name: string; sessions: number; total: number }

export type LessonTier = { min: number; rate: number }
export type SalesTier = { min: number; kind: 'rate' | 'fixed'; value: number }

export type SalaryRules = {
  mode: 'lesson' | 'sales' | 'both'
  baseRate: number
  lessonTiers: LessonTier[]
  salesRate: number
  salesTiers: SalesTier[]
  baseSalary: number
  baseMode: 'add' | 'dropAfter' | 'max'
  baseThreshold: number
}

export type Settings = {
  workType: 'self' | 'company'
  role: 'club' | 'freelance'
  billingDefault: 'package' | 'single'
  venues: Venue[]
  defaultDuration: number
  /** 0 = 不照時數，一次課扣 1 堂；否則一堂幾分鐘 */
  minutesPerCredit: number
  lowRemaining: number
  inactiveDays: number
  theme: 'system' | 'light' | 'dark'
  customFields: CustomField[]
  plans: Plan[]
  tags: Tag[]
  salary: SalaryRules
}

export type Student = {
  id: ID
  name: string
  phone: string
  pricePerLesson: number
  billing?: 'package' | 'single'
  owner: 'self' | 'company'
  tags: ID[]
  fields: Record<ID, string>
  /** 舊版移轉時無法判斷屬於哪個欄位的值（key 是原始欄位 ID），待使用者確認 */
  legacyFields?: Record<ID, string>
  expiresOn?: string
  note: string
  archived: boolean
  /** 開始用這套系統前已上過的堂數（只影響統計） */
  priorLessons?: number
  createdAt: string
}

export type LessonStatus = 'scheduled' | 'attended' | 'late' | 'absent' | 'deduct' | 'cancelled'

export type Lesson = {
  id: ID
  kind: 'lesson' | 'assessment'
  studentId?: ID
  leadId?: ID
  date: string // YYYY-MM-DD
  start: string // HH:MM
  duration: number // 分鐘
  venueId?: ID
  status: LessonStatus
  note: string
  seriesId?: ID
}

export type PaymentKind = 'package' | 'single' | 'deposit' | 'other'

export type Payment = {
  id: ID
  studentId: ID
  date: string
  amount: number
  method: 'cash' | 'transfer' | 'card'
  kind: PaymentKind
  /** 這筆增加的堂數 */
  sessions: number
  note: string
}

export type LeadStatus = 'new' | 'contacted' | 'assessed' | 'converted' | 'declined'

export type Lead = {
  id: ID
  name: string
  phone: string
  source: string
  status: LeadStatus
  assessmentResult?: 'won' | 'lost' | 'again'
  note: string
  createdAt: string
  studentId?: ID
}

export type Collections = {
  students: Student[]
  lessons: Lesson[]
  payments: Payment[]
  leads: Lead[]
}

export type CollectionName = keyof Collections

export type Snapshot = {
  version: number
  settings: Settings | null
  data: Partial<Collections>
}
