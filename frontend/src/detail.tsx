// 學生詳情：概要（介紹、關係人）、InBody 量測紀錄與趨勢、訓練菜單
import { useState, type FormEvent } from 'react'
import { BILLING_LABEL, billingOf, referralsOf, studentStats } from './calc'
import { paymentDetail } from './forms'
import { useStore } from './store'
import type { Measurement, Student, Workout, WorkoutItem } from './types'
import { Empty, Field, Modal, Segmented, num } from './ui'
import { fmtMD, money, today, uid } from './util'

type Tab = 'info' | 'inbody' | 'workout'

export function StudentDetail({ student, onEdit, onClose }: { student: Student; onEdit: () => void; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('info')
  return (
    <Modal title={student.name} onClose={onClose} wide>
      <div className="toolbar">
        <Segmented value={tab} onChange={setTab} options={[['info', '概要'], ['inbody', 'InBody'], ['workout', '訓練菜單']]} />
        <span className="spacer" />
        <button type="button" className="sm" onClick={onEdit}>編輯資料</button>
      </div>
      {tab === 'info' && <Info st={student} />}
      {tab === 'inbody' && <InBody st={student} />}
      {tab === 'workout' && <Workouts st={student} />}
    </Modal>
  )
}

// ---------------- 概要 ----------------

function Info({ st }: { st: Student }) {
  const { data, settings } = useStore()
  const stats = studentStats(st, data, settings)
  const referrer = data.students.find((x) => x.id === st.referrerId)
  const ref = referralsOf(st, data)
  const b = billingOf(st, settings)
  const pays = data.payments.filter((p) => p.studentId === st.id).sort((a, x) => x.date.localeCompare(a.date)).slice(0, 5)
  return (
    <div className="form">
      <dl className="kv">
        <dt>計費方式</dt><dd>{BILLING_LABEL[b]}{st.substitute && <span className="badge muted"> 代課</span>}</dd>
        <dt>{b === 'period' ? '包月到期' : '剩餘堂數'}</dt>
        <dd>{b === 'period' ? stats.periodUntil ?? '—' : b === 'single' ? '單堂制' : `${stats.remaining} 堂`}</dd>
        <dt>已上堂數</dt><dd>{stats.totalAttended} 堂</dd>
        <dt>課程價值</dt><dd>{money(stats.value)}{stats.renewals > 0 && <span className="muted small">（續約 {stats.renewals} 次）</span>}</dd>
        <dt>介紹人</dt><dd>{referrer ? referrer.name : st.referrerId ? '（已刪除的學生）' : '—'}</dd>
        <dt>介紹了</dt>
        <dd>
          {ref.list.length ? (
            <>
              {ref.list.length} 位，帶來 <strong>{money(ref.income)}</strong>
              <div className="muted small">{ref.list.map((x) => x.name).join('、')}</div>
            </>
          ) : '—'}
        </dd>
      </dl>
      <div>
        <div className="field-label">關係人</div>
        {st.relations?.length ? (
          <ul className="list compact">
            {st.relations.map((r) => (
              <li key={r.id} className="list-row">
                <strong>{r.name || '（未填姓名）'}</strong>
                <span className="muted grow">{r.relation}</span>
                {r.phone && <a href={`tel:${r.phone}`}>{r.phone}</a>}
              </li>
            ))}
          </ul>
        ) : <p className="muted small">還沒有登記，編輯資料時可以新增。</p>}
      </div>
      <div>
        <div className="field-label">最近收費</div>
        {pays.length ? (
          <ul className="list compact">
            {pays.map((p) => (
              <li key={p.id} className="list-row">
                <span className="grow">{p.date}　<span className="muted small">{paymentDetail(p, data)}</span></span>
                <strong>{money(p.amount)}</strong>
              </li>
            ))}
          </ul>
        ) : <p className="muted small">還沒有收費紀錄。</p>}
      </div>
    </div>
  )
}

// ---------------- InBody ----------------

type Metric = 'weight' | 'bodyFat' | 'muscle' | 'bmi' | 'visceral'
const METRICS: { k: Metric; label: string; unit: string }[] = [
  { k: 'weight', label: '體重', unit: 'kg' },
  { k: 'bodyFat', label: '體脂率', unit: '%' },
  { k: 'muscle', label: '骨骼肌', unit: 'kg' },
  { k: 'bmi', label: 'BMI', unit: '' },
  { k: 'visceral', label: '內臟脂肪', unit: '級' },
]

/** 把照片縮到長邊 900px 的 JPEG，避免瀏覽器儲存空間被塞爆 */
function shrinkPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      const scale = Math.min(1, 900 / Math.max(img.width, img.height))
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * scale)
      c.height = Math.round(img.height * scale)
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
      URL.revokeObjectURL(url)
      resolve(c.toDataURL('image/jpeg', 0.72))
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('無法讀取這張圖片'))
    }
    img.src = url
  })
}

function InBody({ st }: { st: Student }) {
  const { data } = useStore()
  const list = data.measurements.filter((m) => m.studentId === st.id).sort((a, b) => a.date.localeCompare(b.date))
  const [metric, setMetric] = useState<Metric>('weight')
  const [editing, setEditing] = useState<Measurement | 'new' | null>(null)
  const [viewing, setViewing] = useState<string>()
  const m = METRICS.find((x) => x.k === metric)!
  const points = list.filter((x) => typeof x[metric] === 'number').map((x) => ({ date: x.date, v: x[metric] as number }))
  const first = points[0], last = points.at(-1)
  const diff = first && last && points.length > 1 ? Math.round((last.v - first.v) * 10) / 10 : null

  return (
    <div className="form">
      <div className="row wrap">
        <Segmented size="sm" value={metric} onChange={setMetric} options={METRICS.map((x) => [x.k, x.label])} />
        <span className="spacer" />
        <button type="button" className="sm primary" onClick={() => setEditing('new')}>＋ 新增量測</button>
      </div>
      {points.length >= 2 ? (
        <>
          <TrendChart points={points} unit={m.unit} label={m.label} />
          {diff !== null && last && (
            <p className="small muted">
              {fmtMD(first.date)} → {fmtMD(last.date)}：{m.label} {diff > 0 ? '+' : ''}{diff}{m.unit}
            </p>
          )}
        </>
      ) : (
        <p className="muted small">{m.label}有兩筆以上的紀錄就會畫出變化趨勢。</p>
      )}
      {list.length === 0 ? (
        <Empty>還沒有 InBody 紀錄</Empty>
      ) : (
        <ul className="list">
          {[...list].reverse().map((x) => (
            <li key={x.id} className="list-row">
              {x.photo && (
                <button type="button" className="thumb" onClick={() => setViewing(x.photo)} aria-label={`查看 ${x.date} 的照片`}>
                  <img src={x.photo} alt="" />
                </button>
              )}
              <div className="grow">
                <strong>{x.date}</strong>
                <div className="muted small">
                  {METRICS.filter((k) => typeof x[k.k] === 'number').map((k) => `${k.label} ${x[k.k]}${k.unit}`).join('・') || '只有照片'}
                  {x.note ? `　${x.note}` : ''}
                </div>
              </div>
              <button type="button" className="sm" onClick={() => setEditing(x)}>編輯</button>
            </li>
          ))}
        </ul>
      )}
      {editing && <MeasurementForm st={st} m={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {viewing && (
        <Modal title="InBody 照片" onClose={() => setViewing(undefined)} wide>
          <img className="photo-full" src={viewing} alt="InBody 量測結果照片" />
        </Modal>
      )}
    </div>
  )
}

/** 簡單折線圖：x 依日期等距、y 自動縮放 */
function TrendChart({ points, unit, label }: { points: { date: string; v: number }[]; unit: string; label: string }) {
  const W = 560, H = 180, P = { l: 40, r: 16, t: 16, b: 28 }
  const vs = points.map((p) => p.v)
  let lo = Math.min(...vs), hi = Math.max(...vs)
  if (lo === hi) { lo -= 1; hi += 1 }
  const pad = (hi - lo) * 0.15
  lo -= pad; hi += pad
  const x = (i: number) => P.l + (i * (W - P.l - P.r)) / (points.length - 1)
  const y = (v: number) => P.t + ((hi - v) * (H - P.t - P.b)) / (hi - lo)
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ')
  const ticks = [hi - pad, (hi + lo) / 2, lo + pad]
  const every = Math.ceil(points.length / 6)
  return (
    <svg className="trend" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}變化：${points.map((p) => `${p.date} ${p.v}${unit}`).join('，')}`}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} className="grid" />
          <text x={P.l - 6} y={y(t) + 4} textAnchor="end">{Math.round(t * 10) / 10}</text>
        </g>
      ))}
      <path d={d} className="line" />
      {points.map((p, i) => (
        <g key={p.date + i}>
          <circle cx={x(i)} cy={y(p.v)} r={3.5} className="pt" />
          {(i % every === 0 || i === points.length - 1) && <text x={x(i)} y={H - 8} textAnchor="middle">{fmtMD(p.date)}</text>}
        </g>
      ))}
    </svg>
  )
}

function MeasurementForm({ st, m, onClose }: { st: Student; m?: Measurement; onClose: () => void }) {
  const { save, remove, toast } = useStore()
  const [f, setF] = useState<Measurement>(() => m ?? { id: uid(), studentId: st.id, date: today(), note: '' })
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<Measurement>) => setF((x) => ({ ...x, ...patch }))
  const numOpt = (v: string) => (v === '' ? undefined : num(v))

  async function pick(file?: File) {
    if (!file) return
    setBusy(true)
    try {
      set({ photo: await shrinkPhoto(file) })
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (await save('measurements', f)) onClose()
  }

  return (
    <Modal title={m ? '編輯 InBody 紀錄' : '新增 InBody 紀錄'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Field label="量測日期">
          <input type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} required />
        </Field>
        <div className="grid2">
          {METRICS.map((k) => (
            <Field key={k.k} label={`${k.label}${k.unit ? `（${k.unit}）` : ''}`}>
              <input type="number" step="0.1" min={0} inputMode="decimal" value={f[k.k] ?? ''} onChange={(e) => set({ [k.k]: numOpt(e.target.value) })} />
            </Field>
          ))}
        </div>
        <Field label="結果照片（選填）" hint="照片會縮小後存在這份資料裡，匯出備份也會一起帶走">
          <input type="file" accept="image/*" capture="environment" onChange={(e) => pick(e.target.files?.[0])} />
        </Field>
        {f.photo && (
          <div className="row">
            <img className="thumb-lg" src={f.photo} alt="已選擇的照片預覽" />
            <button type="button" className="sm ghost danger" onClick={() => set({ photo: undefined })}>移除照片</button>
          </div>
        )}
        <Field label="備註">
          <input value={f.note} onChange={(e) => set({ note: e.target.value })} />
        </Field>
        <div className="modal-foot inline">
          {m && <button type="button" className="danger ghost" onClick={async () => { if (confirm('刪除這筆紀錄？') && (await remove('measurements', m.id))) onClose() }}>刪除</button>}
          <span className="spacer" />
          <button type="button" className="ghost" onClick={onClose}>取消</button>
          <button type="submit" className="primary" disabled={busy}>{busy ? '處理照片中…' : '儲存'}</button>
        </div>
      </form>
    </Modal>
  )
}

// ---------------- 訓練菜單 ----------------

const blankItem = (): WorkoutItem => ({ name: '', sets: 3, reps: '10', weight: '' })

function Workouts({ st }: { st: Student }) {
  const { data } = useStore()
  const list = data.workouts.filter((w) => w.studentId === st.id).sort((a, b) => b.date.localeCompare(a.date))
  const [editing, setEditing] = useState<Workout | null>(null)
  const newOne = (from?: Workout): Workout => ({
    id: uid(), studentId: st.id, date: today(), title: from?.title ?? '', items: from ? from.items.map((x) => ({ ...x })) : [blankItem()], note: '',
  })
  return (
    <div className="form">
      <div className="row wrap">
        <span className="muted small grow">每位學生自己的課表內容，可以從上次複製再調整。</span>
        {list[0] && <button type="button" className="sm" onClick={() => setEditing(newOne(list[0]))}>複製上次</button>}
        <button type="button" className="sm primary" onClick={() => setEditing(newOne())}>＋ 新增菜單</button>
      </div>
      {list.length === 0 ? (
        <Empty>還沒有訓練菜單</Empty>
      ) : (
        <ul className="list">
          {list.map((w) => (
            <li key={w.id} className="workout">
              <div className="row">
                <div className="grow">
                  <strong>{w.title || '訓練菜單'}</strong> <span className="muted small">{w.date}</span>
                </div>
                <button type="button" className="sm" onClick={() => setEditing(w)}>編輯</button>
              </div>
              <ol className="workout-items">
                {w.items.map((it, i) => (
                  <li key={i}>
                    <span className="grow">{it.name || '（未命名動作）'}</span>
                    <span className="muted small">{it.sets} 組 × {it.reps}{it.weight ? `・${it.weight}` : ''}</span>
                  </li>
                ))}
              </ol>
              {w.note && <p className="muted small">{w.note}</p>}
            </li>
          ))}
        </ul>
      )}
      {editing && <WorkoutForm w={editing} isNew={!data.workouts.some((x) => x.id === editing.id)} onClose={() => setEditing(null)} />}
    </div>
  )
}

function WorkoutForm({ w, isNew, onClose }: { w: Workout; isNew: boolean; onClose: () => void }) {
  const { save, remove } = useStore()
  const [f, setF] = useState<Workout>(w)
  const set = (patch: Partial<Workout>) => setF((x) => ({ ...x, ...patch }))
  const setItem = (i: number, patch: Partial<WorkoutItem>) => set({ items: f.items.map((x, k) => (k === i ? { ...x, ...patch } : x)) })
  const move = (i: number, d: number) => {
    const items = [...f.items]
    const j = i + d
    if (j < 0 || j >= items.length) return
    ;[items[i], items[j]] = [items[j], items[i]]
    set({ items })
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const items = f.items.filter((x) => x.name.trim()).map((x) => ({ ...x, name: x.name.trim() }))
    if (await save('workouts', { ...f, title: f.title.trim(), items })) onClose()
  }

  return (
    <Modal title={isNew ? '新增訓練菜單' : '編輯訓練菜單'} onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        <div className="grid2">
          <Field label="標題">
            <input autoFocus value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="例如：下肢＋核心" />
          </Field>
          <Field label="日期">
            <input type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} required />
          </Field>
        </div>
        <div className="sub-box" role="group" aria-label="動作清單">
          <div className="workout-head muted small" aria-hidden="true">
            <span>動作</span><span>組數</span><span>次數</span><span>重量</span><span />
          </div>
          {f.items.map((it, i) => (
            <div key={i} className="workout-row">
              <input aria-label={`第 ${i + 1} 個動作名稱`} placeholder="例如：深蹲" value={it.name} onChange={(e) => setItem(i, { name: e.target.value })} />
              <input aria-label={`第 ${i + 1} 個動作組數`} type="number" min={0} value={it.sets || ''} onChange={(e) => setItem(i, { sets: num(e.target.value) })} />
              <input aria-label={`第 ${i + 1} 個動作次數`} placeholder="10 或 30 秒" value={it.reps} onChange={(e) => setItem(i, { reps: e.target.value })} />
              <input aria-label={`第 ${i + 1} 個動作重量`} placeholder="40kg" value={it.weight} onChange={(e) => setItem(i, { weight: e.target.value })} />
              <span className="row">
                <button type="button" className="sm ghost" aria-label="往上移" onClick={() => move(i, -1)} disabled={i === 0}>↑</button>
                <button type="button" className="sm ghost danger" aria-label={`移除第 ${i + 1} 個動作`} onClick={() => set({ items: f.items.filter((_, k) => k !== i) })}>✕</button>
              </span>
            </div>
          ))}
          <button type="button" className="sm" onClick={() => set({ items: [...f.items, blankItem()] })}>＋ 新增動作</button>
        </div>
        <Field label="備註">
          <textarea rows={2} value={f.note} onChange={(e) => set({ note: e.target.value })} />
        </Field>
        <div className="modal-foot inline">
          {!isNew && <button type="button" className="danger ghost" onClick={async () => { if (confirm('刪除這份菜單？') && (await remove('workouts', f.id))) onClose() }}>刪除</button>}
          <span className="spacer" />
          <button type="button" className="ghost" onClick={onClose}>取消</button>
          <button type="submit" className="primary">儲存</button>
        </div>
      </form>
    </Modal>
  )
}
