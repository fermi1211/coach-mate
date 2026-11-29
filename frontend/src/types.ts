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
  /** 收費時依堂數自動算到期日：每堂給幾天效期，0 = 不自動計算 */
  validityDays: number
  theme: 'system' | 'light' | 'dark'
  customFields: CustomField[]
  plans: Plan[]
  tags: Tag[]
  salary: SalaryRules
}

/** 關係人：家人、緊急聯絡人等 */
export type Relation = { id: ID; name: string; relation: string; phone: string }

export type Billing = 'package' | 'single' | 'period'

export type Student = {
  id: ID
  name: string
  phone: string
  pricePerLesson: number
  /** package = 包堂制、single = 單堂制、period = 期限制（包月，期間內不限堂數） */
  billing?: Billing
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
  /** 介紹人（另一位學生） */
  referrerId?: ID
  relations?: Relation[]
  /** 代課學生：幫其他教練代的課，不列入自己的客群、排行與提醒 */
  substitute?: boolean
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

/** package = 主約（購買堂數）、addon = 加購（綁在主約下）、period = 期限制（包月） */
export type PaymentKind = 'package' | 'addon' | 'period' | 'single' | 'deposit' | 'other'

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
  /** 加購綁定的主約收費 ID */
  parentId?: ID
  /** 期限制的開始日 */
  validFrom?: string
  /** 堂數或期限的到期日 */
  validUntil?: string
}

/** InBody 量測紀錄 */
export type Measurement = {
  id: ID
  studentId: ID
  date: string
  weight?: number // 體重 kg
  bodyFat?: number // 體脂率 %
  muscle?: number // 骨骼肌重 kg
  bmi?: number
  visceral?: number // 內臟脂肪等級
  /** 縮小過的照片（data URL） */
  photo?: string
  note: string
}

export type WorkoutItem = { name: string; sets: number; reps: string; weight: string }

/** 學生的訓練菜單 */
export type Workout = {
  id: ID
  studentId: ID
  date: string
  title: string
  items: WorkoutItem[]
  note: string
}

/** 個人行程：自己的訓練或私事，不扣堂也不計薪 */
export type PersonalEvent = {
  id: ID
  title: string
  kind: 'training' | 'personal'
  date: string
  start: string
  duration: number
  note: string
  seriesId?: ID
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
  measurements: Measurement[]
  workouts: Workout[]
  events: PersonalEvent[]
}

export type CollectionName = keyof Collections

export type Snapshot = {
  version: number
  settings: Settings | null
  data: Partial<Collections>
}
