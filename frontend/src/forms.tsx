// 共用表單：學生、排課、收費、續約、名單
import { useState, type FormEvent } from 'react'
import { billingOf, LEAD_SOURCES, LEAD_STATUS_LABEL, STATUS_LABEL, studentStats } from './calc'
import { useStore } from './store'
import type { Lead, Lesson, LessonStatus, Payment, PaymentKind, Student } from './types'
import { Field, Modal, Segmented, num } from './ui'
import { addDays, money, today, uid } from './util'

const Actions = ({ onCancel, onDelete, submit = '儲存' }: { onCancel: () => void; onDelete?: () => void; submit?: string }) => (
  <>
    {onDelete && <button type="button" className="danger ghost" onClick={onDelete}>刪除</button>}
    <span className="spacer" />
    <button type="button" className="ghost" onClick={onCancel}>取消</button>
    <button type="submit" className="primary">{submit}</button>
  </>
)

// ---------------- 學生 ----------------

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
  const set = (patch: Partial<Student>) => setF((x) => ({ ...x, ...patch }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!f.name.trim()) return
    await save('students', { ...f, name: f.name.trim() })
    const n = num(initial.sessions)
    if (!student && n > 0) {
      await save('payments', {
        id: uid(), studentId: f.id, date: today(), amount: num(initial.amount), method: 'transfer',
        kind: 'package', sessions: n, note: '首次購買',
      })
    }
    onSaved?.(f)
    onClose()
  }

  async function del() {
    if (!student) return
    const lessons = data.lessons.filter((l) => l.studentId === student.id).map((l) => l.id)
    const pays = data.payments.filter((p) => p.studentId === student.id).map((p) => p.id)
    if (!confirm(`確定刪除「${student.name}」？\n連同 ${lessons.length} 堂課與 ${pays.length} 筆收費紀錄都會刪掉，無法復原。\n只是不再上課的話，建議用「封存」。`)) return
    await removeMany('lessons', lessons)
    await removeMany('payments', pays)
    await removeMany('students', [student.id])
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
              <option value="">跟預設（{settings.billingDefault === 'package' ? '包堂制' : '單堂制'}）</option>
              <option value="package">包堂制</option>
              <option value="single">單堂制</option>
            </select>
          </Field>
          {settings.workType === 'company' && (
            <Field label="這位學生算">
              <Segmented value={f.owner} onChange={(owner) => set({ owner })} options={[['company', '算公司的'], ['self', '自己接的']]} />
            </Field>
          )}
          <Field label="到期日（選填）">
            <input type="date" value={f.expiresOn ?? ''} onChange={(e) => set({ expiresOn: e.target.value || undefined })} />
          </Field>
        </div>

        {!student && (
          <div className="sub-box">
            <div className="field-label">購買堂數（選填，會記一筆收費）</div>
            {settings.plans.length > 0 && (
              <div className="chips-row">
                {settings.plans.map((p) => (
                  <button
                    type="button"
                    key={p.id}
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
          <Field label="標籤">
            <div className="chips-row">
              {settings.tags.map((t) => (
                <button type="button" key={t.id} className={`pill ${f.tags.includes(t.id) ? 'on' : ''}`} style={{ ['--c' as string]: t.color }} onClick={() => toggleTag(t.id)}>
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

        <Field label="備註">
          <textarea rows={2} value={f.note} onChange={(e) => set({ note: e.target.value })} />
        </Field>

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

// ---------------- 續約 / 記收費 ----------------

const KIND_LABEL: Record<PaymentKind, string> = { package: '續約／購買堂數', single: '單堂', deposit: '訂金', other: '其他' }
export const METHOD_LABEL: Record<Payment['method'], string> = { cash: '現金', transfer: '轉帳', card: '刷卡' }
export const PAY_KIND_SHORT: Record<PaymentKind, string> = { package: '購買堂數', single: '單堂', deposit: '訂金', other: '其他' }

export function PaymentForm({
  payment, studentId, onClose,
}: { payment?: Payment; studentId?: string; onClose: () => void }) {
  const { data, settings, save, remove } = useStore()
  const st = data.students.find((s) => s.id === (payment?.studentId ?? studentId))
  const defaultKind: PaymentKind = st && billingOf(st, settings) === 'single' ? 'single' : 'package'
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
      },
  )
  const set = (patch: Partial<Payment>) => setF((x) => ({ ...x, ...patch }))
  const active = data.students.filter((s) => !s.archived || s.id === f.studentId).sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'))
  const cur = data.students.find((s) => s.id === f.studentId)
  const stats = cur && studentStats(cur, data, settings)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!f.studentId) return
    await save('payments', f)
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
        {stats && <p className="muted small">目前剩 {stats.remaining} 堂・已上 {stats.totalAttended} 堂</p>}
        <Field label="類型">
          <Segmented
            size="sm"
            value={f.kind}
            onChange={(kind) => set({ kind, sessions: kind === 'single' ? 1 : kind === 'package' ? f.sessions : 0 })}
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
        <div className="grid2">
          <Field label="金額">
            <input type="number" min={0} inputMode="numeric" value={f.amount || ''} onChange={(e) => set({ amount: num(e.target.value) })} required />
          </Field>
          <Field label="增加堂數">
            <input type="number" min={0} value={f.sessions || ''} onChange={(e) => set({ sessions: num(e.target.value) })} />
          </Field>
          <Field label="日期">
            <input type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} required />
          </Field>
          <Field label="付款方式">
            <select value={f.method} onChange={(e) => set({ method: e.target.value as Payment['method'] })}>
              {Object.entries(METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
        </div>
        <Field label="備註">
          <input value={f.note} onChange={(e) => set({ note: e.target.value })} placeholder="例如：第 2 期、加購" />
        </Field>
        <div className="modal-foot inline">
          <Actions
            onCancel={onClose}
            onDelete={payment ? async () => { if (confirm('刪除這筆收費？')) { await remove('payments', payment.id); onClose() } } : undefined}
          />
        </div>
      </form>
    </Modal>
  )
}

// ---------------- 排課 ----------------

export function LessonForm({
  lesson, date, kind = 'lesson', studentId, leadId, onClose,
}: { lesson?: Lesson; date?: string; kind?: Lesson['kind']; studentId?: string; leadId?: string; onClose: () => void }) {
  const { data, settings, saveMany, removeMany } = useStore()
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
  const set = (patch: Partial<Lesson>) => setF((x) => ({ ...x, ...patch }))
  const students = data.students.filter((s) => !s.archived || s.id === f.studentId).sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'))
  const leads = data.leads.filter((l) => l.status !== 'converted' && l.status !== 'declined' || l.id === f.leadId)

  const conflicts = data.lessons.filter((l) => {
    if (l.id === f.id || l.date !== f.date || l.status === 'cancelled') return false
    const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
    const a = toMin(f.start), b = a + f.duration, c = toMin(l.start), d = c + l.duration
    return a < d && c < b
  })

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (f.kind === 'lesson' ? !f.studentId : !f.leadId) return
    if (lesson || repeat === 0) {
      await saveMany('lessons', [f])
    } else {
      const seriesId = uid()
      await saveMany(
        'lessons',
        Array.from({ length: repeat + 1 }, (_, i) => ({ ...f, id: i === 0 ? f.id : uid(), date: addDays(f.date, i * 7), seriesId })),
      )
    }
    onClose()
  }

  async function del() {
    if (!lesson) return
    const future = lesson.seriesId ? data.lessons.filter((l) => l.seriesId === lesson.seriesId && l.date >= lesson.date && l.status === 'scheduled') : []
    if (future.length > 1) {
      const all = confirm(`這堂是每週重複的課。\n按「確定」刪除這堂與之後 ${future.length - 1} 堂還沒上的；按「取消」只刪這一堂。`)
      await removeMany('lessons', all ? future.map((l) => l.id) : [lesson.id])
    } else {
      if (!confirm('刪除這堂課？')) return
      await removeMany('lessons', [lesson.id])
    }
    onClose()
  }

  return (
    <Modal title={lesson ? '編輯' + (f.kind === 'lesson' ? '課程' : '檢測') : f.kind === 'lesson' ? '排課' : '排檢測'} onClose={onClose}>
      <form onSubmit={submit} className="form">
        {!lesson && (
          <Segmented value={f.kind} onChange={(k) => set({ kind: k })} options={[['lesson', '課程'], ['assessment', '檢測（不扣堂）']]} />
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
        <Field label="時長">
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
                <input className="w-num" type="number" min={10} step={5} value={f.duration} onChange={(e) => set({ duration: num(e.target.value) })} /> 分鐘
              </span>
            )}
          </div>
        </Field>
        {settings.venues.length > 0 && (
          <Field label="地點">
            <select value={f.venueId ?? ''} onChange={(e) => set({ venueId: e.target.value || undefined })}>
              <option value="">不指定</option>
              {settings.venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </Field>
        )}
        {!lesson && (
          <Field label="每週重複">
            <select value={repeat} onChange={(e) => setRepeat(Number(e.target.value))}>
              <option value={0}>不重複</option>
              {[3, 7, 11, 15, 23].map((n) => <option key={n} value={n}>之後 {n} 週（共 {n + 1} 堂）</option>)}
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
          <p className="warn small">
            ⚠ 這個時段和 {conflicts.length} 堂撞到了（{conflicts.map((c) => `${c.start} ${data.students.find((s) => s.id === c.studentId)?.name ?? data.leads.find((l) => l.id === c.leadId)?.name ?? ''}`).join('、')}）
          </p>
        )}
        <div className="modal-foot inline">
          <Actions onCancel={onClose} onDelete={lesson ? del : undefined} submit={lesson ? '儲存' : '排入課表'} />
        </div>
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
          await save('leads', { ...f, name: f.name.trim() })
          onClose()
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
          <Actions onCancel={onClose} onDelete={lead ? async () => { if (confirm('刪除這筆名單？')) { await remove('leads', lead.id); onClose() } } : undefined} />
        </div>
      </form>
    </Modal>
  )
}
