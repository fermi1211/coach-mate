// 共用表單：學生、排課、收費、續約、名單
import { useRef, useState, type FormEvent } from 'react'
import { fitsField, resolveLegacyField } from './legacy'
import { BILLING_LABEL, billingOf, contractOn, EVENT_KIND_LABEL, expiryFor, findConflicts, LEAD_SOURCES, LEAD_STATUS_LABEL, periodEnd, STATUS_LABEL, studentStats } from './calc'
import { progressLabel, scanReceipt, type OcrProgress, type Scanned } from './ocr'
import { useStore } from './store'
import type { Collections, Lead, Lesson, LessonStatus, Payment, PaymentKind, PersonalEvent, Student } from './types'
import { Field, Modal, Segmented, num, useNav } from './ui'
import { addDays, fmtMD, money, today, uid } from './util'

const Actions = ({ onCancel, onDelete, submit = '儲存', disabled }: { onCancel: () => void; onDelete?: () => void; submit?: string; disabled?: boolean }) => (
  <>
    {onDelete && <button type="button" className="danger ghost" onClick={onDelete}>刪除</button>}
    <span className="spacer" />
    <button type="button" onClick={onCancel}>取消</button>
    <button type="submit" className="primary" disabled={disabled}>{submit}</button>
  </>
)

// ---------------- 學生 ----------------

const FIELD_TYPE_HINT = { text: '文字', number: '需要數字', date: '需要日期', select: '不是可選的選項' } as const

export function StudentForm({
  student, initial: draft, onSaved, onClose,
}: { student?: Student; initial?: Student; onSaved?: (s: Student) => void; onClose: () => void }) {
  const { settings, save, data, removeMany } = useStore()
  const [f, setF] = useState<Student>(
    () =>
      student ?? draft ?? {
        id: uid(),
        name: '',
        phone: '',
        pricePerLesson: settings.plans.find((p) => p.sessions > 1)?.total
          ? Math.round(settings.plans.find((p) => p.sessions > 1)!.total / settings.plans.find((p) => p.sessions > 1)!.sessions)
          : 1000,
        owner: settings.workType === 'company' ? 'company' : 'self',
        tags: [],
        fields: {},
        note: '',
        archived: false,
        createdAt: today(),
      },
  )
  const [initial, setInitial] = useState({ planId: '', sessions: '', amount: '' })
  // 初購收費用固定 ID，重試時不會重複記帳
  const [initialPayId] = useState(uid)
  const [initialPaid, setInitialPaid] = useState(false)
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<Student>) => setF((x) => ({ ...x, ...patch }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!f.name.trim() || busy) return
    setBusy(true)
    try {
      // 任何一筆寫入失敗就保留表單內容，讓使用者直接重試
      if (!(await save('students', { ...f, name: f.name.trim() }))) return
      const n = num(initial.sessions)
      if (!student && n > 0 && !initialPaid) {
        const ok = await save('payments', {
          id: initialPayId, studentId: f.id, date: today(), amount: num(initial.amount), method: 'transfer',
          kind: 'package', sessions: n, note: '首次購買', validUntil: expiryFor(today(), n, settings),
        })
        if (!ok) return
        setInitialPaid(true)
      }
      onSaved?.(f)
      onClose()
    } finally {
      setBusy(false)
    }
  }

  async function del() {
    if (!student) return
    const lessons = data.lessons.filter((l) => l.studentId === student.id).map((l) => l.id)
    const pays = data.payments.filter((p) => p.studentId === student.id).map((p) => p.id)
    const ms = data.measurements.filter((m) => m.studentId === student.id).map((m) => m.id)
    const ws = data.workouts.filter((w) => w.studentId === student.id).map((w) => w.id)
    if (!confirm(`確定刪除「${student.name}」？\n連同 ${lessons.length} 堂課、${pays.length} 筆收費、${ms.length} 筆 InBody 與 ${ws.length} 份菜單都會刪掉，無法復原。\n只是不再上課的話，建議用「封存」。`)) return
    if (!(await removeMany('lessons', lessons))) return
    if (!(await removeMany('payments', pays))) return
    if (!(await removeMany('measurements', ms))) return
    if (!(await removeMany('workouts', ws))) return
    if (!(await removeMany('students', [student.id]))) return
    onClose()
  }

  const toggleTag = (id: string) => set({ tags: f.tags.includes(id) ? f.tags.filter((t) => t !== id) : [...f.tags, id] })

  return (
    <Modal title={student ? `編輯 ${student.name}` : '新增學生'} onClose={onClose}>
      <form onSubmit={submit} className="form">
        <div className="grid2">
          <Field label="姓名">
            <input autoFocus value={f.name} onChange={(e) => set({ name: e.target.value })} required />
          </Field>
          <Field label="電話">
            <input type="tel" value={f.phone} onChange={(e) => set({ phone: e.target.value })} />
          </Field>
          <Field label="每堂費用">
            <input type="number" min={0} inputMode="numeric" value={f.pricePerLesson || ''} onChange={(e) => set({ pricePerLesson: num(e.target.value) })} />
          </Field>
          <Field label="計費方式">
            <select value={f.billing ?? ''} onChange={(e) => set({ billing: (e.target.value || undefined) as Student['billing'] })}>
              <option value="">跟預設（{BILLING_LABEL[settings.billingDefault]}）</option>
              <option value="package">包堂制</option>
              <option value="single">單堂制</option>
              <option value="period">期限制（包月）</option>
            </select>
          </Field>
          {settings.workType === 'company' && (
            <Field label="這位學生算" group>
              <Segmented value={f.owner} onChange={(owner) => set({ owner })} options={[['company', '算公司的'], ['self', '自己接的']]} />
            </Field>
          )}
          <Field label="到期日（選填）">
            <input type="date" value={f.expiresOn ?? ''} onChange={(e) => set({ expiresOn: e.target.value || undefined })} />
          </Field>
        </div>

        {!student && (
          <div className="sub-box">
            <div className="field-label" id={`${f.id}-plans`}>購買堂數（選填，會記一筆收費）</div>
            {settings.plans.length > 0 && (
              <div className="chips-row" role="group" aria-labelledby={`${f.id}-plans`}>
                {settings.plans.map((p) => (
                  <button
                    type="button"
                    key={p.id}
                    aria-pressed={initial.planId === p.id}
                    className={`pill ${initial.planId === p.id ? 'on' : ''}`}
                    onClick={() => setInitial({ planId: p.id, sessions: String(p.sessions), amount: String(p.total) })}
                  >
                    {p.name}・{money(p.total)}
                  </button>
                ))}
              </div>
            )}
            <div className="grid2">
              <Field label="堂數">
                <input type="number" min={0} value={initial.sessions} onChange={(e) => setInitial({ ...initial, planId: '', sessions: e.target.value })} />
              </Field>
              <Field label="金額">
                <input type="number" min={0} value={initial.amount} onChange={(e) => setInitial({ ...initial, planId: '', amount: e.target.value })} />
              </Field>
            </div>
          </div>
        )}

        {student && (
          <Field label="開始用之前已上過的堂數" hint="只影響「已上幾堂」與排行榜，不影響剩餘堂數">
            <input type="number" min={0} value={f.priorLessons ?? ''} onChange={(e) => set({ priorLessons: num(e.target.value) || undefined })} />
          </Field>
        )}

        {settings.tags.length > 0 && (
          <Field label="標籤" group>
            <div className="chips-row">
              {settings.tags.map((t) => (
                <button type="button" key={t.id} aria-pressed={f.tags.includes(t.id)} className={`pill custom ${f.tags.includes(t.id) ? 'on' : ''}`} style={{ ['--c' as string]: t.color }} onClick={() => toggleTag(t.id)}>
                  {t.name}
                </button>
              ))}
            </div>
          </Field>
        )}

        {settings.customFields.length > 0 && (
          <div className="grid2">
            {settings.customFields.map((cf) => {
              const v = f.fields[cf.id] ?? ''
              const onChange = (val: string) => set({ fields: { ...f.fields, [cf.id]: val } })
              return (
                <Field key={cf.id} label={cf.name}>
                  {cf.type === 'select' ? (
                    <select value={v} onChange={(e) => onChange(e.target.value)}>
                      <option value="">—</option>
                      {cf.options.map((o) => <option key={o}>{o}</option>)}
                    </select>
                  ) : (
                    <input type={cf.type === 'number' ? 'number' : cf.type === 'date' ? 'date' : 'text'} value={v} onChange={(e) => onChange(e.target.value)} />
                  )}
                </Field>
              )
            })}
          </div>
        )}

        {f.legacyFields && Object.keys(f.legacyFields).length > 0 && (
          <div className="sub-box" role="group" aria-labelledby={`${f.id}-legacy`}>
            <div className="field-label" id={`${f.id}-legacy`}>舊版資料待確認</div>
            <p className="muted small">這些值是舊版留下的，系統無法判斷原本屬於哪個欄位。請選擇要放到哪裡，按「儲存」後生效。</p>
            {Object.entries(f.legacyFields).map(([key, v]) => {
              const dup = settings.customFields.find((cf) => f.fields[cf.id] === v)
              return (
                <label key={key} className="field">
                  <span className="field-label">「{v}」{dup && <span className="muted">（目前也填在「{dup.name}」，選別的欄位會從那裡移除）</span>}</span>
                  <select
                    value=""
                    onChange={(e) => {
                      if (!e.target.value) return
                      const target = e.target.value === '__drop' ? null : settings.customFields.find((cf) => cf.id === e.target.value)
                      if (target === undefined) return
                      const r = resolveLegacyField(f, key, target)
                      if (r) set({ fields: r.fields, legacyFields: r.legacyFields })
                    }}
                  >
                    <option value="">選擇欄位…</option>
                    {settings.customFields.map((cf) => {
                      const ok = fitsField(cf, v)
                      return (
                        <option key={cf.id} value={cf.id} disabled={!ok}>
                          放到「{cf.name}」{ok ? '' : `（格式不符：${FIELD_TYPE_HINT[cf.type]}）`}
                        </option>
                      )
                    })}
                    <option value="__drop">捨棄這筆舊資料</option>
                  </select>
                </label>
              )
            })}
          </div>
        )}

        <Field label="介紹人（選填）" hint="會統計每位學生介紹了幾位、帶來多少收入">
          <select value={f.referrerId ?? ''} onChange={(e) => set({ referrerId: e.target.value || undefined })}>
            <option value="">沒有／不是學生介紹</option>
            {data.students
              .filter((x) => x.id !== f.id)
              .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'))
              .map((x) => <option key={x.id} value={x.id}>{x.name}{x.archived ? '（封存）' : ''}</option>)}
          </select>
        </Field>

        <RelationsEditor value={f.relations ?? []} onChange={(relations) => set({ relations: relations.length ? relations : undefined })} />

        <Field label="備註">
          <textarea rows={2} value={f.note} onChange={(e) => set({ note: e.target.value })} />
        </Field>

        <label className="check">
          <input type="checkbox" checked={!!f.substitute} onChange={(e) => set({ substitute: e.target.checked || undefined })} /> 代課學生（幫其他教練代課，不列入自己的客群、排行與提醒）
        </label>

        {student && (
          <label className="check">
            <input type="checkbox" checked={f.archived} onChange={(e) => set({ archived: e.target.checked })} /> 封存（不再上課，資料保留在統計裡）
          </label>
        )}

        <div className="modal-foot inline">
          <Actions onCancel={onClose} onDelete={student ? del : undefined} />
        </div>
      </form>
    </Modal>
  )
}

function RelationsEditor({ value, onChange }: { value: NonNullable<Student['relations']>; onChange: (v: NonNullable<Student['relations']>) => void }) {
  const upd = (i: number, patch: Partial<NonNullable<Student['relations']>[number]>) => onChange(value.map((r, k) => (k === i ? { ...r, ...patch } : r)))
  return (
    <div className="sub-box" role="group" aria-label="關係人">
      <div className="row">
        <span className="field-label grow">關係人（家人、緊急聯絡人）</span>
        <button type="button" className="sm ghost" onClick={() => onChange([...value, { id: uid(), name: '', relation: '', phone: '' }])}>＋ 新增</button>
      </div>
      {value.map((r, i) => (
        <div key={r.id} className="rel-row">
          <input aria-label="關係人姓名" placeholder="姓名" value={r.name} onChange={(e) => upd(i, { name: e.target.value })} />
          <input aria-label="關係" placeholder="關係（例如：媽媽）" value={r.relation} onChange={(e) => upd(i, { relation: e.target.value })} />
          <input aria-label="關係人電話" type="tel" placeholder="電話" value={r.phone} onChange={(e) => upd(i, { phone: e.target.value })} />
          <button type="button" className="sm ghost danger" aria-label={`移除關係人 ${r.name}`} onClick={() => onChange(value.filter((_, k) => k !== i))}>✕</button>
        </div>
      ))}
    </div>
  )
}

// ---------------- 續約 / 記收費 ----------------

const KIND_LABEL: Record<PaymentKind, string> = {
  package: '續約／購買堂數', addon: '加購', period: '期限制（包月）', single: '單堂', deposit: '訂金', other: '其他',
}
export const METHOD_LABEL: Record<Payment['method'], string> = { cash: '現金', transfer: '轉帳', card: '刷卡' }
export const PAY_KIND_SHORT: Record<PaymentKind, string> = {
  package: '購買堂數', addon: '加購', period: '包月', single: '單堂', deposit: '訂金', other: '其他',
}

const PERIOD_MONTHS = [1, 3, 6, 12]

/** 收費紀錄的一行說明：堂數、包月期間、綁定的主約 */
export function paymentDetail(p: Payment, data: Collections) {
  const parts: string[] = [PAY_KIND_SHORT[p.kind]]
  if (p.sessions > 0 && (p.kind === 'package' || p.kind === 'addon')) parts[0] += ` ${p.sessions} 堂`
  if (p.kind === 'period' && p.validUntil) parts.push(`${p.validFrom ?? p.date} ～ ${p.validUntil}`)
  else if (p.validUntil) parts.push(`${p.validUntil} 到期`)
  if (p.kind === 'addon') {
    const parent = data.payments.find((x) => x.id === p.parentId)
    parts.push(parent ? `綁 ${parent.date} 的 ${parent.sessions} 堂主約` : '沒有主約')
  }
  return parts.join(' · ')
}

export function PaymentForm({
  payment, studentId, onClose,
}: { payment?: Payment; studentId?: string; onClose: () => void }) {
  const { data, settings, save, remove } = useStore()
  const st = data.students.find((s) => s.id === (payment?.studentId ?? studentId))
  const b = st && billingOf(st, settings)
  const defaultKind: PaymentKind = b === 'single' ? 'single' : b === 'period' ? 'period' : 'package'
  const [f, setF] = useState<Payment>(
    () =>
      payment ?? {
        id: uid(),
        studentId: studentId ?? '',
        date: today(),
        amount: defaultKind === 'single' && st ? st.pricePerLesson : 0,
        method: 'transfer',
        kind: defaultKind,
        sessions: defaultKind === 'single' ? 1 : 0,
        note: '',
        ...(defaultKind === 'period' ? { validFrom: today(), validUntil: periodEnd(today(), 1) } : {}),
      },
  )
  // 到期日使用者手動改過就不再自動帶入
  const [expiryTouched, setExpiryTouched] = useState(!!payment?.validUntil)
  const [months, setMonths] = useState(1)
  const set = (patch: Partial<Payment>) =>
    setF((x) => {
      const n = { ...x, ...patch }
      if (n.kind === 'period') {
        if (!expiryTouched && ('validFrom' in patch || 'kind' in patch)) n.validUntil = periodEnd(n.validFrom ?? n.date, months)
      } else if (n.kind === 'package' || n.kind === 'addon') {
        if (!expiryTouched) n.validUntil = expiryFor(n.date, n.sessions, settings)
      }
      return n
    })
  const active = data.students.filter((s) => !s.archived || s.id === f.studentId).sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'))
  const cur = data.students.find((s) => s.id === f.studentId)
  const stats = cur && studentStats(cur, data, settings)
  // 加購自動綁到這天仍在效期內的包堂主約（不能綁到自己；已過期的主約不綁）
  const others = { ...data, payments: data.payments.filter((p) => p.id !== f.id) }
  const parent = f.kind === 'addon' && f.studentId ? contractOn(f.studentId, f.date, others, ['package'], true) : undefined
  const expiredParent = f.kind === 'addon' && f.studentId && !parent ? contractOn(f.studentId, f.date, others, ['package']) : undefined
  // 包月的到期日不能早於開始日
  const periodFrom = f.validFrom ?? f.date
  const badPeriod = f.kind === 'period' && !!f.validUntil && f.validUntil < periodFrom
  const isNewSessions = f.kind === 'package' || f.kind === 'addon'

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!f.studentId || badPeriod) return
    const doc: Payment = {
      ...f,
      parentId: f.kind === 'addon' ? parent?.id : undefined,
      validFrom: f.kind === 'period' ? (f.validFrom ?? f.date) : undefined,
      sessions: f.kind === 'period' ? 0 : f.sessions,
      validUntil: f.kind === 'single' || f.kind === 'deposit' || f.kind === 'other' ? undefined : f.validUntil || undefined,
    }
    if (!(await save('payments', doc))) return
    // 新的到期日比學生目前的晚，就同步到學生資料的到期日
    if (cur && doc.validUntil && (!cur.expiresOn || doc.validUntil > cur.expiresOn)) {
      if (!(await save('students', { ...cur, expiresOn: doc.validUntil }))) return
    }
    onClose()
  }

  return (
    <Modal title={payment ? '編輯收費' : f.kind === 'package' ? '續約／記收費' : '記收費'} onClose={onClose}>
      <form onSubmit={submit} className="form">
        <Field label="學生">
          <select value={f.studentId} onChange={(e) => set({ studentId: e.target.value })} required>
            <option value="">選擇學生</option>
            {active.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        {stats && cur && (
          <p className="muted small">
            {billingOf(cur, settings) === 'period'
              ? stats.periodUntil ? `包月到 ${stats.periodUntil}` : '還沒有包月紀錄'
              : `目前剩 ${stats.remaining} 堂`}
            ・已上 {stats.totalAttended} 堂
          </p>
        )}
        <Field label="類型" group>
          <Segmented
            size="sm"
            value={f.kind}
            onChange={(kind) => set({ kind, sessions: kind === 'single' ? 1 : kind === 'package' || kind === 'addon' ? f.sessions : 0, validFrom: kind === 'period' ? (f.validFrom ?? f.date) : f.validFrom })}
            options={(Object.keys(KIND_LABEL) as PaymentKind[]).map((k) => [k, KIND_LABEL[k]])}
          />
        </Field>
        {f.kind === 'package' && settings.plans.length > 0 && (
          <div className="chips-row">
            {settings.plans.map((p) => (
              <button type="button" key={p.id} className={`pill ${f.sessions === p.sessions && f.amount === p.total ? 'on' : ''}`} onClick={() => set({ sessions: p.sessions, amount: p.total })}>
                {p.name}・{money(p.total)}
              </button>
            ))}
          </div>
        )}
        <ScanBox
          onResult={(r) => {
            const patch: Partial<Payment> = {}
            if (r.amount) patch.amount = r.amount
            if (r.sessions && f.kind !== 'period' && f.kind !== 'single') patch.sessions = r.sessions
            if (r.date) {
              patch.date = r.date
              if (f.kind === 'period') patch.validFrom = r.date
            }
            set(patch)
          }}
        />
        {f.kind === 'addon' && (
          <p className={`small ${parent ? 'muted' : 'warn'}`}>
            {parent
              ? `會綁到 ${parent.date} 的 ${parent.sessions} 堂主約（${money(parent.amount)}）`
              : expiredParent
                ? `⚠ ${expiredParent.date} 的主約已在 ${expiredParent.validUntil} 到期，這筆加購不會綁定主約`
                : '⚠ 這位學生在這天之前沒有購買堂數的主約，加購會沒有綁定的主約'}
          </p>
        )}
        <div className="grid2">
          <Field label="金額">
            <input type="number" min={0} inputMode="numeric" value={f.amount || ''} onChange={(e) => set({ amount: num(e.target.value) })} required />
          </Field>
          {f.kind !== 'period' && (
            <Field label="增加堂數" hint={isNewSessions && f.sessions > 0 && f.amount > 0 ? `每堂 ${money(f.amount / f.sessions)}` : undefined}>
              <input type="number" min={0} value={f.sessions || ''} onChange={(e) => set({ sessions: num(e.target.value) })} />
            </Field>
          )}
          <Field label="日期">
            <input type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} required />
          </Field>
          <Field label="付款方式">
            <select value={f.method} onChange={(e) => set({ method: e.target.value as Payment['method'] })}>
              {Object.entries(METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          {f.kind === 'period' && (
            <>
              <Field label="開始日">
                <input type="date" value={f.validFrom ?? f.date} onChange={(e) => set({ validFrom: e.target.value })} required />
              </Field>
              <Field label="期間">
                <select
                  value={months}
                  onChange={(e) => {
                    const m = Number(e.target.value)
                    setMonths(m)
                    setExpiryTouched(false)
                    setF((x) => ({ ...x, validUntil: periodEnd(x.validFrom ?? x.date, m) }))
                  }}
                >
                  {PERIOD_MONTHS.map((m) => <option key={m} value={m}>{m} 個月</option>)}
                </select>
              </Field>
            </>
          )}
          {(isNewSessions || f.kind === 'period') && (
            <Field
              label={f.kind === 'period' ? '到期日' : '到期日（選填）'}
              hint={f.kind !== 'period' && settings.validityDays > 0 && !expiryTouched ? `依「每堂 ${settings.validityDays} 天」自動算` : undefined}
            >
              <input
                type="date"
                value={f.validUntil ?? ''}
                min={f.kind === 'period' ? periodFrom : undefined}
                required={f.kind === 'period'}
                aria-invalid={badPeriod || undefined}
                onChange={(e) => { setExpiryTouched(true); setF((x) => ({ ...x, validUntil: e.target.value || undefined })) }}
              />
            </Field>
          )}
        </div>
        {badPeriod && <p className="banner warn-box small" role="alert">到期日不能早於開始日（{periodFrom}），請修改後再儲存。</p>}
        {f.kind === 'period' && cur && billingOf(cur, settings) !== 'period' && (
          <p className="muted small">這位學生目前是{BILLING_LABEL[billingOf(cur, settings)]}；要改成照期限管理，到學生資料把計費方式改成「期限制（包月）」。</p>
        )}
        <Field label="備註">
          <input value={f.note} onChange={(e) => set({ note: e.target.value })} placeholder="例如：第 2 期" />
        </Field>
        <div className="modal-foot inline">
          <Actions
            onCancel={onClose}
            onDelete={payment ? async () => { if (confirm('刪除這筆收費？') && (await remove('payments', payment.id))) onClose() } : undefined}
          />
        </div>
      </form>
    </Modal>
  )
}

/** 拍合約或收據：辨識後把找到的值帶進表單，使用者確認後才儲存 */
function ScanBox({ onResult }: { onResult: (r: Scanned) => void }) {
  const file = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<OcrProgress | null>(null)
  const [result, setResult] = useState<Scanned | null>(null)
  const [error, setError] = useState('')

  async function pick(file?: File) {
    if (!file) return
    setError('')
    setResult(null)
    setBusy({ status: 'loading tesseract core', progress: 0 })
    try {
      const r = await scanReceipt(file, setBusy)
      setResult(r)
      onResult(r)
    } catch {
      setError('辨識失敗，請重拍一張或手動輸入')
    } finally {
      setBusy(null)
    }
  }

  const found = result && [
    result.sessions && `${result.sessions} 堂`,
    result.amount && money(result.amount),
    result.date,
  ].filter(Boolean)

  return (
    <div className="scan-box">
      <button type="button" className="sm" disabled={!!busy} onClick={() => file.current?.click()}>📷 拍合約／收據帶入</button>
      <input ref={file} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = '' }} />
      {busy ? (
        <span className="muted small" role="status">
          {progressLabel(busy)}{busy.status === 'recognizing text' ? ` ${Math.round(busy.progress * 100)}%` : '…'}
        </span>
      ) : (
        !result && !error && <span className="muted small">照片只在這台裝置上辨識，不會上傳</span>
      )}
      {error && <span className="warn small" role="alert">{error}</span>}
      {result && (
        <div className="scan-result">
          <span className={`small ${found?.length ? '' : 'warn'}`} role="status">
            {found?.length ? `已帶入：${found.join('・')}，請確認後再儲存` : '沒找到堂數、金額或日期，請手動輸入'}
          </span>
          {result.text && (
            <details>
              <summary className="muted small">看辨識出的文字</summary>
              <pre className="scan-text">{result.text}</pre>
            </details>
          )}
        </div>
      )}
    </div>
  )
}

// ---------------- 排課 ----------------

const REPEAT_OPTIONS = [3, 7, 11, 15, 23]
const MAX_REPEAT = Math.max(...REPEAT_OPTIONS)

export function LessonForm({
  lesson, date, kind = 'lesson', studentId, leadId, onClose,
}: { lesson?: Lesson; date?: string; kind?: Lesson['kind']; studentId?: string; leadId?: string; onClose: () => void }) {
  const { data, settings, saveMany, removeMany } = useStore()
  const { go } = useNav()
  const [f, setF] = useState<Lesson>(
    () =>
      lesson ?? {
        id: uid(),
        kind,
        studentId,
        leadId,
        date: date ?? today(),
        start: '10:00',
        duration: settings.defaultDuration,
        venueId: settings.venues[0]?.id,
        status: 'scheduled',
        note: '',
      },
  )
  const [repeat, setRepeat] = useState(0)
  const [custom, setCustom] = useState(![60, 90].includes(f.duration))
  const [confirmDelete, setConfirmDelete] = useState<Lesson[] | null>(null)
  // 系列的 ID 與每堂的 ID 在這個表單開著時固定不變：寫入失敗後重試會覆蓋同一批，不會多出重複的課
  const [seriesId] = useState(uid)
  const [seriesIds] = useState(() => Array.from({ length: MAX_REPEAT + 1 }, uid))
  const idAt = (i: number) => (i === 0 ? f.id : seriesIds[i])
  const set = (patch: Partial<Lesson>) => setF((x) => ({ ...x, ...patch }))
  const students = data.students.filter((s) => !s.archived || s.id === f.studentId).sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'))
  const leads = data.leads.filter((l) => l.status !== 'converted' && l.status !== 'declined' || l.id === f.leadId)

  // 俱樂部教練一定要登記上課地點；自由教練可以不填
  const venueRequired = settings.role === 'club'
  const noVenueYet = venueRequired && settings.venues.length === 0

  // 每週重複時，整個系列的每一天都要檢查撞課
  const dates = !lesson && repeat > 0 ? Array.from({ length: repeat + 1 }, (_, i) => addDays(f.date, i * 7)) : [f.date]
  const draftIds = new Set(dates.map((_, i) => idAt(i)))
  const { lessons: conflicts, events: eventConflicts } = findConflicts(dates, f.start, f.duration, data, draftIds)
  const whoOf = (c: Lesson) => data.students.find((s) => s.id === c.studentId)?.name ?? data.leads.find((l) => l.id === c.leadId)?.name ?? ''

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (f.kind === 'lesson' ? !f.studentId : !f.leadId) return
    if (venueRequired && !f.venueId) return
    let ok: boolean
    if (lesson || repeat === 0) {
      ok = await saveMany('lessons', [f])
    } else {
      ok = await saveMany(
        'lessons',
        dates.map((d, i) => ({ ...f, id: idAt(i), date: d, seriesId })),
      )
    }
    if (ok) onClose()
  }

  async function del() {
    if (!lesson) return
    const future = lesson.seriesId ? data.lessons.filter((l) => l.seriesId === lesson.seriesId && l.date >= lesson.date && l.status === 'scheduled') : []
    if (future.length > 1) {
      // 系列課程改用三個明確選項，避免「取消」被當成「只刪這一堂」
      setConfirmDelete(future)
      return
    }
    if (!confirm('刪除這堂課？')) return
    if (await removeMany('lessons', [lesson.id])) onClose()
  }

  async function delSeries(ids: string[]) {
    if (await removeMany('lessons', ids)) onClose()
    else setConfirmDelete(null)
  }

  return (
    <Modal title={lesson ? '編輯' + (f.kind === 'lesson' ? '課程' : '檢測') : f.kind === 'lesson' ? '排課' : '排檢測'} onClose={onClose}>
      <form onSubmit={submit} className="form">
        {!lesson && (
          <Segmented label="類型" value={f.kind} onChange={(k) => set({ kind: k })} options={[['lesson', '課程'], ['assessment', '檢測（不扣堂）']]} />
        )}
        {f.kind === 'lesson' ? (
          <Field label="學生">
            <select value={f.studentId ?? ''} onChange={(e) => set({ studentId: e.target.value })} required>
              <option value="">選擇學生</option>
              {students.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
        ) : (
          <Field label="潛在客戶" hint={leads.length === 0 ? '先到「分析 → 名單」新增潛在客群' : undefined}>
            <select value={f.leadId ?? ''} onChange={(e) => set({ leadId: e.target.value })} required>
              <option value="">選擇名單</option>
              {leads.map((l) => <option key={l.id} value={l.id}>{l.name}（{l.source}）</option>)}
            </select>
          </Field>
        )}
        <div className="grid2">
          <Field label="日期">
            <input type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} required />
          </Field>
          <Field label="開始時間">
            <input type="time" step={300} value={f.start} onChange={(e) => set({ start: e.target.value })} required />
          </Field>
        </div>
        <Field label="時長" group>
          <div className="row wrap">
            <Segmented
              size="sm"
              value={custom ? 'c' : String(f.duration)}
              onChange={(v) => {
                if (v === 'c') setCustom(true)
                else { setCustom(false); set({ duration: Number(v) }) }
              }}
              options={[['60', '1 小時'], ['90', '1.5 小時'], ['c', '自訂']]}
            />
            {custom && (
              <span className="row">
                <input className="w-num" type="number" min={10} step={5} aria-label="自訂時長（分鐘）" value={f.duration} onChange={(e) => set({ duration: num(e.target.value) })} /> 分鐘
              </span>
            )}
          </div>
        </Field>
        {noVenueYet ? (
          <div className="banner warn-box">
            <span className="grow">俱樂部教練排課要登記上課地點，請先新增第一個場館。</span>
            <button type="button" className="sm primary" onClick={() => { onClose(); go('settings') }}>到設定新增場館</button>
          </div>
        ) : settings.venues.length > 0 && (
          <Field label={venueRequired ? '地點（必填）' : '地點'}>
            <select value={f.venueId ?? ''} onChange={(e) => set({ venueId: e.target.value || undefined })} required={venueRequired}>
              <option value="">{venueRequired ? '選擇場館' : '不指定'}</option>
              {settings.venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </Field>
        )}
        {!lesson && (
          <Field label="每週重複">
            <select value={repeat} onChange={(e) => setRepeat(Number(e.target.value))}>
              <option value={0}>不重複</option>
              {REPEAT_OPTIONS.map((n) => <option key={n} value={n}>之後 {n} 週（共 {n + 1} 堂）</option>)}
            </select>
          </Field>
        )}
        {lesson && (
          <Field label="狀態">
            <select value={f.status} onChange={(e) => set({ status: e.target.value as LessonStatus })}>
              {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
        )}
        <Field label="備註">
          <input value={f.note} onChange={(e) => set({ note: e.target.value })} placeholder="例如：腿部訓練" />
        </Field>
        {conflicts.length > 0 && (
          <p className="banner warn-box small" role="alert">
            ⚠ {dates.length > 1 ? '這個系列' : '這個時段'}和 {conflicts.length} 堂撞到了（
            {conflicts.map((c) => `${dates.length > 1 ? fmtMD(c.date) + ' ' : ''}${c.start} ${whoOf(c)}`).join('、')}）
          </p>
        )}
        {eventConflicts.length > 0 && (
          <p className="warn small" role="alert">
            ⚠ 和個人行程撞到：{eventConflicts.map((x) => `${dates.length > 1 ? fmtMD(x.date) + ' ' : ''}${x.start} ${x.title}`).join('、')}（仍可排入）
          </p>
        )}
        {confirmDelete ? (
          <div className="sub-box" role="group" aria-label="刪除重複課程">
            <p className="small">這堂是每週重複的課，之後還有 {confirmDelete.length - 1} 堂還沒上。要怎麼刪？</p>
            <div className="row wrap">
              <button type="button" className="ghost" autoFocus onClick={() => setConfirmDelete(null)}>取消</button>
              <button type="button" className="danger ghost" onClick={() => delSeries([lesson!.id])}>只刪這一堂</button>
              <button type="button" className="danger" onClick={() => delSeries(confirmDelete.map((l) => l.id))}>刪這堂及後續 {confirmDelete.length - 1} 堂</button>
            </div>
          </div>
        ) : (
          <div className="modal-foot inline">
            <Actions onCancel={onClose} onDelete={lesson ? del : undefined} submit={lesson ? '儲存' : '排入課表'} disabled={noVenueYet} />
          </div>
        )}
      </form>
    </Modal>
  )
}

// ---------------- 個人行程 ----------------

export function EventForm({ event, date, onClose }: { event?: PersonalEvent; date?: string; onClose: () => void }) {
  const { data, saveMany, removeMany } = useStore()
  const [f, setF] = useState<PersonalEvent>(
    () => event ?? { id: uid(), title: '', kind: 'training', date: date ?? today(), start: '12:00', duration: 60, note: '' },
  )
  const [repeat, setRepeat] = useState(0)
  const [confirmDelete, setConfirmDelete] = useState<PersonalEvent[] | null>(null)
  // 跟排課一樣：表單開著時 ID 固定，重試不會重複
  const [seriesId] = useState(uid)
  const [seriesIds] = useState(() => Array.from({ length: MAX_REPEAT + 1 }, uid))
  const idAt = (i: number) => (i === 0 ? f.id : seriesIds[i])
  const set = (patch: Partial<PersonalEvent>) => setF((x) => ({ ...x, ...patch }))
  const dates = !event && repeat > 0 ? Array.from({ length: repeat + 1 }, (_, i) => addDays(f.date, i * 7)) : [f.date]
  const c = findConflicts(dates, f.start, f.duration, data, new Set(dates.map((_, i) => idAt(i))))
  const whoOf = (l: Lesson) => data.students.find((s) => s.id === l.studentId)?.name ?? data.leads.find((x) => x.id === l.leadId)?.name ?? ''
  const pre = (d: string) => (dates.length > 1 ? fmtMD(d) + ' ' : '')

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!f.title.trim()) return
    const base = { ...f, title: f.title.trim() }
    const ok = event || repeat === 0
      ? await saveMany('events', [base])
      : await saveMany('events', dates.map((d, i) => ({ ...base, id: idAt(i), date: d, seriesId })))
    if (ok) onClose()
  }

  async function del() {
    if (!event) return
    const future = event.seriesId ? data.events.filter((x) => x.seriesId === event.seriesId && x.date >= event.date) : []
    if (future.length > 1) return setConfirmDelete(future)
    if (!confirm('刪除這個行程？')) return
    if (await removeMany('events', [event.id])) onClose()
  }

  return (
    <Modal title={event ? '編輯個人行程' : '新增個人行程'} onClose={onClose}>
      <form onSubmit={submit} className="form">
        <Segmented label="類型" value={f.kind} onChange={(kind) => set({ kind })} options={[['training', EVENT_KIND_LABEL.training], ['personal', EVENT_KIND_LABEL.personal]]} />
        <Field label="標題">
          <input autoFocus value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder={f.kind === 'training' ? '例如：自己練腿' : '例如：看牙醫'} required />
        </Field>
        <div className="grid2">
          <Field label="日期">
            <input type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} required />
          </Field>
          <Field label="開始時間">
            <input type="time" step={300} value={f.start} onChange={(e) => set({ start: e.target.value })} required />
          </Field>
          <Field label="時長（分鐘）">
            <input type="number" min={5} step={5} value={f.duration} onChange={(e) => set({ duration: num(e.target.value) })} required />
          </Field>
          {!event && (
            <Field label="每週重複">
              <select value={repeat} onChange={(e) => setRepeat(Number(e.target.value))}>
                <option value={0}>不重複</option>
                {REPEAT_OPTIONS.map((n) => <option key={n} value={n}>之後 {n} 週（共 {n + 1} 次）</option>)}
              </select>
            </Field>
          )}
        </div>
        <Field label="備註">
          <input value={f.note} onChange={(e) => set({ note: e.target.value })} />
        </Field>
        {(c.lessons.length > 0 || c.events.length > 0) && (
          <p className="warn small" role="alert">
            ⚠ 時段有重疊（仍可儲存）：
            {[...c.lessons.map((l) => `${pre(l.date)}${l.start} ${whoOf(l)} 的課`), ...c.events.map((x) => `${pre(x.date)}${x.start} ${x.title}`)].join('、')}
          </p>
        )}
        {confirmDelete ? (
          <div className="sub-box" role="group" aria-label="刪除重複行程">
            <p className="small">這是每週重複的行程，之後還有 {confirmDelete.length - 1} 次。要怎麼刪？</p>
            <div className="row wrap">
              <button type="button" className="ghost" autoFocus onClick={() => setConfirmDelete(null)}>取消</button>
              <button type="button" className="danger ghost" onClick={async () => { if (await removeMany('events', [event!.id])) onClose() }}>只刪這一次</button>
              <button type="button" className="danger" onClick={async () => { if (await removeMany('events', confirmDelete.map((x) => x.id))) onClose() }}>刪這次及後續 {confirmDelete.length - 1} 次</button>
            </div>
          </div>
        ) : (
          <div className="modal-foot inline">
            <Actions onCancel={onClose} onDelete={event ? del : undefined} submit={event ? '儲存' : '加入行程'} />
          </div>
        )}
      </form>
    </Modal>
  )
}

// ---------------- 名單 ----------------

export function LeadForm({ lead, onClose }: { lead?: Lead; onClose: () => void }) {
  const { save, remove } = useStore()
  const [f, setF] = useState<Lead>(
    () => lead ?? { id: uid(), name: '', phone: '', source: '網路', status: 'new', note: '', createdAt: today() },
  )
  const set = (patch: Partial<Lead>) => setF((x) => ({ ...x, ...patch }))
  return (
    <Modal title={lead ? `編輯名單：${lead.name}` : '新增潛在客群'} onClose={onClose}>
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!f.name.trim()) return
          if (await save('leads', { ...f, name: f.name.trim() })) onClose()
        }}
      >
        <div className="grid2">
          <Field label="姓名">
            <input autoFocus value={f.name} onChange={(e) => set({ name: e.target.value })} required />
          </Field>
          <Field label="電話">
            <input type="tel" value={f.phone} onChange={(e) => set({ phone: e.target.value })} />
          </Field>
          <Field label="來源">
            <select value={f.source} onChange={(e) => set({ source: e.target.value })}>
              {LEAD_SOURCES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </Field>
          <Field label="進度">
            <select value={f.status} onChange={(e) => set({ status: e.target.value as Lead['status'] })}>
              {Object.entries(LEAD_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="建立日期">
            <input type="date" value={f.createdAt} onChange={(e) => set({ createdAt: e.target.value })} />
          </Field>
        </div>
        <Field label="備註">
          <input value={f.note} onChange={(e) => set({ note: e.target.value })} />
        </Field>
        <div className="modal-foot inline">
          <Actions onCancel={onClose} onDelete={lead ? async () => { if (confirm('刪除這筆名單？') && (await remove('leads', lead.id))) onClose() } : undefined} />
        </div>
      </form>
    </Modal>
  )
}
