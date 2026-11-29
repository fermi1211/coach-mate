import { createContext, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { buildDemo } from '../demo'
import { LOCAL_ONLY } from '../api'
import { useStore } from '../store'
import type { CustomField, Settings, Snapshot } from '../types'
import { Avatar, Field, Icon, PageHead, Segmented, TagChip, num, type IconName } from '../ui'
import { money, today, uid } from '../util'
import { parseSnapshot } from '../validate'

const COLORS = ['#e5484d', '#f5a524', '#30a46c', '#0091ff', '#8e4ec6', '#d6409f', '#12a594', '#6e6e6e']

function Row({ title, desc, children }: { title: string; desc?: ReactNode; children: ReactNode }) {
  return (
    <div className="pref">
      <div className="grow">
        <h3>{title}</h3>
        {desc && <p>{desc}</p>}
      </div>
      <div className="pref-control">{children}</div>
    </div>
  )
}

// ---------------- 可展開的設定分區 ----------------
type SectionId = 'work' | 'venues' | 'general' | 'fields' | 'plans' | 'salary' | 'tags' | 'data' | 'about'
const OpenCtx = createContext<{ open: Set<SectionId>; toggle: (id: SectionId, on: boolean) => void }>({ open: new Set(), toggle: () => {} })

function Section({ id, title, sub, icon, children }: { id: SectionId; title: string; sub: string; icon: IconName; children: ReactNode }) {
  const { open, toggle } = useContext(OpenCtx)
  return (
    <details id={`sett-${id}`} className="card section" open={open.has(id)} onToggle={(e) => toggle(id, (e.currentTarget as HTMLDetailsElement).open)}>
      <summary>
        <Avatar><Icon name={icon} /></Avatar>
        <span className="grow">
          <strong>{title}</strong>
          <small>{sub}</small>
        </span>
        <span aria-hidden="true" className="caret">›</span>
      </summary>
      <div className="details-body">{children}</div>
    </details>
  )
}

export default function SettingsPage() {
  const { settings: s, updateSettings: up, data } = useStore()
  const sal = s.salary
  const upSal = (patch: Partial<Settings['salary']>) => up({ salary: { ...sal, ...patch } })
  const [open, setOpen] = useState<Set<SectionId>>(() => new Set(['work']))
  const ctx = useMemo(
    () => ({
      open,
      toggle: (id: SectionId, on: boolean) =>
        setOpen((cur) => {
          if (cur.has(id) === on) return cur
          const next = new Set(cur)
          if (on) next.add(id)
          else next.delete(id)
          return next
        }),
    }),
    [open],
  )
  const jump = (id: SectionId) => {
    ctx.toggle(id, true)
    window.setTimeout(() => document.getElementById(`sett-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30)
  }

  return (
    <OpenCtx.Provider value={ctx}>
      <PageHead title="設定" sub="偏好、課程管理與資料" />

      <div className="settings-layout">
      <div className="stack">
      <Section id="work" title="工作型態" sub="計薪身份與預設計費" icon="students">
        <Row title="工作型態" desc={s.workType === 'company' ? '收入先進公司，畫面會顯示抽成後的「實拿」。' : '收多少算多少，扣掉場地成本就是淨收。'}>
          <Segmented value={s.workType} onChange={(workType) => up({ workType })} options={[['self', '自己接案'], ['company', '公司教練']]} />
        </Row>
        <Row title="身份" desc={s.role === 'club' ? '在健身房或場館授課，排課時要登記上課地點。' : '自由教練，地點可以不填。'}>
          <Segmented value={s.role} onChange={(role) => up({ role })} options={[['club', '俱樂部教練'], ['freelance', '自由教練']]} />
        </Row>
        <Row
          title="計費方式（預設）"
          desc={<>包堂制：先買一包堂數再慢慢扣，歸零就列進「待續約」。單堂制：上一堂收一堂。<br />目前有 {data.students.filter((x) => x.billing).length} 位學生自己指定了收法。</>}
        >
          <Segmented value={s.billingDefault} onChange={(billingDefault) => up({ billingDefault })} options={[['package', '包堂制'], ['single', '單堂制']]} />
        </Row>
      </Section>

      <Venues />

      <Section id="general" title="一般" sub="課程時長、提醒與外觀" icon="settings">
        <Row title="預設課程時長" desc="排課時預先帶入的長度">
          <select value={s.defaultDuration} onChange={(e) => up({ defaultDuration: Number(e.target.value) })}>
            {[30, 45, 50, 60, 90, 120].map((m) => <option key={m} value={m}>{m >= 60 ? `${m / 60} 小時` : `${m} 分鐘`}</option>)}
          </select>
        </Row>
        <Row title="照時數扣堂" desc={s.minutesPerCredit ? `上 ${s.minutesPerCredit} 分鐘算 1 堂，1.5 小時的課會扣 ${(90 / s.minutesPerCredit).toFixed(1)} 堂` : '目前不管上多久，一次課都只扣 1 堂'}>
          <select value={s.minutesPerCredit} onChange={(e) => up({ minutesPerCredit: Number(e.target.value) })}>
            <option value={0}>不照時數</option>
            {[30, 45, 50, 60, 90, 120].map((m) => <option key={m} value={m}>一堂 {m >= 60 ? `${m / 60} 小時` : `${m} 分鐘`}</option>)}
          </select>
        </Row>
        <Row title="堂數效期" desc={s.validityDays ? `收費時自動算到期日：10 堂 × ${s.validityDays} 天 = ${10 * s.validityDays} 天後到期，可在收費時手動改` : '目前收費時不自動算到期日'}>
          <span className="row"><span>每堂</span><input className="w-num" type="number" min={0} aria-label="每堂效期天數" value={s.validityDays || ''} placeholder="0" onChange={(e) => up({ validityDays: num(e.target.value) })} /> 天</span>
        </Row>
        <Row title="堂數快用完的提醒" desc="總覽頁從剩幾堂開始提醒你該談續約">
          <span className="row"><input className="w-num" type="number" min={0} value={s.lowRemaining} onChange={(e) => up({ lowRemaining: num(e.target.value) })} /> 堂</span>
        </Row>
        <Row title="太久沒上課的提醒" desc="總覽頁從幾天沒上課開始提醒你該約他">
          <span className="row"><input className="w-num" type="number" min={1} value={s.inactiveDays} onChange={(e) => up({ inactiveDays: num(e.target.value) })} /> 天</span>
        </Row>
        <Row title="外觀" desc="淺色／深色／跟隨系統">
          <Segmented value={s.theme} onChange={(theme) => up({ theme })} options={[['system', '系統'], ['light', '淺色'], ['dark', '深色']]} />
        </Row>
      </Section>

      <CustomFields />
      <Plans />

      {s.workType === 'company' && (
        <Section id="salary" title="薪資規則" sub="抽成級距、業績獎金與底薪" icon="billing">
          <Row title="公司怎麼給錢" desc={{ lesson: '只依上課堂數抽成。', sales: '只依簽約金額抽業績獎金。', both: '鐘點照上課算，另外再依簽約金額抽一筆業績獎金。' }[sal.mode]}>
            <Segmented value={sal.mode} onChange={(mode) => upSal({ mode })} options={[['lesson', '依上課'], ['sales', '依簽約'], ['both', '兩者都算']]} />
          </Row>
          <p className="muted small">只算實際上到的課：已出席、遲到與扣課才計薪，缺席與取消都不算。課程收入用每位學生資料裡的每堂費用加總。</p>

          {sal.mode !== 'sales' && (
            <>
              <h3>抽成級距</h3>
              <Row title="未達門檻">
                <span className="row"><input className="w-num" type="number" min={0} max={100} value={sal.baseRate} onChange={(e) => upSal({ baseRate: num(e.target.value) })} /> %</span>
              </Row>
              <TierList
                items={sal.lessonTiers.map((t) => `滿 ${t.min} 堂抽 ${t.rate}%`)}
                onDelete={(i) => upSal({ lessonTiers: sal.lessonTiers.filter((_, k) => k !== i) })}
              />
              <TierAdd
                fields={[['滿', '堂'], ['抽', '%']]}
                onAdd={([min, rate]) => upSal({ lessonTiers: [...sal.lessonTiers, { min, rate }].sort((a, b) => a.min - b.min) })}
              />
              <p className="muted small">例如「滿 40 堂抽 55%、滿 60 堂抽 60%」。當月堂數會對應到最高符合的那一級。</p>
            </>
          )}

          {sal.mode !== 'lesson' && (
            <>
              <h3>業績獎金</h3>
              <Row title="簽約抽成" desc="學生每次續約／簽約的金額，抽這個趴數當獎金。">
                <span className="row"><input className="w-num" type="number" min={0} max={100} value={sal.salesRate} onChange={(e) => upSal({ salesRate: num(e.target.value) })} /> %</span>
              </Row>
              <TierList
                items={sal.salesTiers.map((t) => `滿 ${money(t.min)} ${t.kind === 'rate' ? `抽 ${t.value}%` : `給 ${money(t.value)}`}`)}
                onDelete={(i) => upSal({ salesTiers: sal.salesTiers.filter((_, k) => k !== i) })}
              />
              <SalesTierAdd onAdd={(t) => upSal({ salesTiers: [...sal.salesTiers, t].sort((a, b) => a.min - b.min) })} />
              <p className="muted small">當月業績總額會對應到最高符合的那一級，沒達到任何一級就用上面的簽約抽成。想做成「達標才有獎金」，把簽約抽成填 0。</p>
            </>
          )}

          <h3>底薪</h3>
          <Row title="底薪" desc="沒有底薪就填 0，抽成金額直接當作薪資。">
            <input className="w-money" type="number" min={0} value={sal.baseSalary} onChange={(e) => upSal({ baseSalary: num(e.target.value) })} />
          </Row>
          <Row
            title="底薪怎麼給"
            desc={{
              add: '每個月都領底薪加抽成。',
              dropAfter: `不滿 ${sal.baseThreshold} 堂時領底薪加抽成；滿 ${sal.baseThreshold} 堂之後底薪歸零，只算抽成。`,
              max: '底薪和抽成取比較高的那個。',
            }[sal.baseMode]}
          >
            <Segmented size="sm" value={sal.baseMode} onChange={(baseMode) => upSal({ baseMode })} options={[['add', '底薪＋抽成'], ['dropAfter', '達標後取消底薪'], ['max', '取高者']]} />
          </Row>
          {sal.baseMode === 'dropAfter' && (
            <Row title="堂數門檻">
              <span className="row"><input className="w-num" type="number" min={0} value={sal.baseThreshold} onChange={(e) => upSal({ baseThreshold: num(e.target.value) })} /> 堂</span>
            </Row>
          )}
        </Section>
      )}

      <Tags />
      <DataCard />

      <Section id="about" title="關於" sub="版本與資料存放位置" icon="settings">
        <dl className="kv">
          <dt>版本</dt><dd>v0.1（第一階段：網頁版）</dd>
          <dt>建置</dt><dd><BuildInfo /></dd>
          <dt>資料存放位置</dt><dd>{LOCAL_ONLY ? '這台裝置的瀏覽器' : 'Go 後端 + SQLite'}</dd>
        </dl>
      </Section>
      </div>

      <section className="card settings-side">
        <div className="card-head"><h2>{LOCAL_ONLY ? '瀏覽器資料' : '資料庫'}</h2></div>
        <p className="muted small">
          {LOCAL_ONLY
            ? '學生、課表與收費資料儲存在這台裝置的瀏覽器。換裝置或清除瀏覽器資料就會不見，請定期匯出備份。'
            : '資料存在後端資料庫（backend/coach.db）。還是建議偶爾匯出一份備份。'}
        </p>
        <p className="muted small mt">{data.students.length} 位學生・{data.lessons.length} 堂課・{data.payments.length} 筆收費・{data.leads.length} 筆名單</p>
        <div className="row wrap mt">
          <button type="button" className="primary" onClick={() => jump('data')}>管理備份</button>
          <button type="button" onClick={() => jump('about')}>版本資訊</button>
        </div>
      </section>
      </div>
    </OpenCtx.Provider>
  )
}

/** 顯示這份網站是從哪個 commit、什麼時候打包的，用來確認線上是不是最新版 */
function BuildInfo() {
  const { sha, time, repoUrl, ci } = __BUILD_INFO__
  const short = sha.slice(0, 7)
  const when = new Date(time).toLocaleString('zh-TW', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  })
  return (
    <>
      {short ? (
        repoUrl ? <a href={`${repoUrl}/commit/${sha}`} target="_blank" rel="noreferrer"><code>{short}</code></a> : <code>{short}</code>
      ) : '（無 commit 資訊）'}
      {' ・ '}{when}（台灣時間）
      {!ci && <span className="muted">・本機打包</span>}
    </>
  )
}

function TierList({ items, onDelete }: { items: string[]; onDelete: (i: number) => void }) {
  if (!items.length) return null
  return (
    <ul className="list compact">
      {items.map((t, i) => (
        <li key={t + i} className="list-row">
          <span className="grow">{t}</span>
          <button type="button" className="sm ghost danger" onClick={() => onDelete(i)}>刪除</button>
        </li>
      ))}
    </ul>
  )
}

function TierAdd({ fields, onAdd }: { fields: [string, string][]; onAdd: (v: number[]) => void }) {
  const [v, setV] = useState(fields.map(() => ''))
  return (
    <form
      className="row wrap add-row"
      onSubmit={(e) => {
        e.preventDefault()
        if (v.some((x) => x === '')) return
        onAdd(v.map(Number))
        setV(fields.map(() => ''))
      }}
    >
      {fields.map(([pre, post], i) => (
        <span key={i} className="row">
          {pre}
          <input className="w-num" type="number" min={0} value={v[i]} onChange={(e) => setV(v.map((x, k) => (k === i ? e.target.value : x)))} />
          {post}
        </span>
      ))}
      <button type="submit" className="sm">加入</button>
    </form>
  )
}

function SalesTierAdd({ onAdd }: { onAdd: (t: Settings['salary']['salesTiers'][number]) => void }) {
  const [min, setMin] = useState('')
  const [kind, setKind] = useState<'rate' | 'fixed'>('rate')
  const [value, setValue] = useState('')
  return (
    <form
      className="row wrap add-row"
      onSubmit={(e) => {
        e.preventDefault()
        if (!min || !value) return
        onAdd({ min: Number(min), kind, value: Number(value) })
        setMin('')
        setValue('')
      }}
    >
      滿 <input className="w-money" type="number" min={0} value={min} onChange={(e) => setMin(e.target.value)} /> 元
      <Segmented size="sm" value={kind} onChange={setKind} options={[['rate', '抽'], ['fixed', '給']]} />
      <input className="w-money" type="number" min={0} value={value} onChange={(e) => setValue(e.target.value)} /> {kind === 'rate' ? '%' : '元'}
      <button type="submit" className="sm">加入</button>
    </form>
  )
}

function Venues() {
  const { settings: s, updateSettings: up } = useStore()
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const self = s.workType === 'self'
  const set = (id: string, patch: Partial<Settings['venues'][number]>) => up({ venues: s.venues.map((v) => (v.id === id ? { ...v, ...patch } : v)) })
  return (
    <Section id="venues" title="上課場館" sub="排課時可以直接選" icon="schedule">
      {s.venues.length > 0 && (
        <ul className="list">
          {s.venues.map((v) => (
            <li key={v.id} className="list-row wrap">
              <div className="grow">
                <strong>{v.name}</strong>
                <div className="muted small">{v.address}</div>
              </div>
              {self && (
                <span className="row small">
                  場地成本
                  <select value={v.costType} onChange={(e) => set(v.id, { costType: e.target.value as 'perLesson' | 'percent' })}>
                    <option value="perLesson">每堂</option>
                    <option value="percent">抽成</option>
                  </select>
                  <input className="w-num" type="number" min={0} value={v.costValue} onChange={(e) => set(v.id, { costValue: num(e.target.value) })} />
                  {v.costType === 'perLesson' ? '元' : '%'}
                </span>
              )}
              <button type="button" className="sm ghost danger" onClick={() => confirm(`刪除「${v.name}」？`) && up({ venues: s.venues.filter((x) => x.id !== v.id) })}>刪除</button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="row wrap add-row"
        onSubmit={(e) => {
          e.preventDefault()
          if (!name.trim()) return
          up({ venues: [...s.venues, { id: uid(), name: name.trim(), address: address.trim(), costType: 'perLesson', costValue: 0 }] })
          setName('')
          setAddress('')
        }}
      >
        <input placeholder="場館名稱" value={name} onChange={(e) => setName(e.target.value)} />
        <input placeholder="地址（選填）" value={address} onChange={(e) => setAddress(e.target.value)} />
        <button type="submit" className="sm">加入</button>
      </form>
      <p className="muted small">
        {self ? '自己接案時，場地成本會在收費頁從收入裡扣掉。' : '公司教練的場地成本已經反映在抽成裡，所以這裡不問場租 —— 工作型態改成「自己接案」才會出現。'}
      </p>
    </Section>
  )
}

function CustomFields() {
  const { settings: s, updateSettings: up } = useStore()
  const set = (id: string, patch: Partial<CustomField>) => up({ customFields: s.customFields.map((f) => (f.id === id ? { ...f, ...patch } : f)) })
  const move = (i: number, d: number) => {
    const arr = [...s.customFields]
    const j = i + d
    if (j < 0 || j >= arr.length) return
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
    up({ customFields: arr })
  }
  return (
    <Section id="fields" title="自訂欄位" sub="名稱、型別與順序" icon="analytics">
      <ul className="list">
        {s.customFields.map((f, i) => (
          <li key={f.id} className="cf-row">
            <input aria-label="欄位名稱" value={f.name} onChange={(e) => set(f.id, { name: e.target.value })} />
            <select aria-label="型別" value={f.type} onChange={(e) => set(f.id, { type: e.target.value as CustomField['type'] })}>
              <option value="text">文字</option>
              <option value="number">數字</option>
              <option value="date">日期</option>
              <option value="select">單選</option>
            </select>
            {f.type === 'select' && (
              <OptionsInput value={f.options} onChange={(options) => set(f.id, { options })} />
            )}
            <span className="row">
              <button type="button" className="sm ghost" aria-label="上移" onClick={() => move(i, -1)}>↑</button>
              <button type="button" className="sm ghost" aria-label="下移" onClick={() => move(i, 1)}>↓</button>
              <button type="button" className="sm ghost danger" onClick={() => confirm(`刪除欄位「${f.name}」？學生已填的值會一起消失。`) && up({ customFields: s.customFields.filter((x) => x.id !== f.id) })}>刪除</button>
            </span>
          </li>
        ))}
      </ul>
      <button type="button" className="sm" onClick={() => up({ customFields: [...s.customFields, { id: uid(), name: '新欄位', type: 'text', options: [] }] })}>
        ＋ 新增欄位
      </button>
      <p className="muted small">改名字不會弄丟學生已經填的值。順序就是學生表單上的順序。名稱含「生日」的日期欄位會用來算年齡分佈。</p>
    </Section>
  )
}

/** 逗號分隔的選項輸入；失焦才寫回，避免打字時被拆掉 */
function OptionsInput({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState(value.join(', '))
  return (
    <input
      aria-label="選項"
      placeholder="選項（用逗號分隔）"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => onChange(text.split(/[,，、]/).map((x) => x.trim()).filter(Boolean))}
    />
  )
}

function Plans() {
  const { settings: s, updateSettings: up } = useStore()
  const [name, setName] = useState('')
  const [sessions, setSessions] = useState('')
  const [price, setPrice] = useState('')
  const [mode, setMode] = useState<'total' | 'unit'>('total')
  return (
    <Section id="plans" title="課程方案" sub="續約時可以直接套用" icon="billing">
      <ul className="list compact">
        {s.plans.map((p) => (
          <li key={p.id} className="list-row">
            <div className="grow">
              <strong>{p.name}</strong>
              <div className="muted small">{p.sessions} 堂・{money(p.total)}・每堂 {money(p.total / p.sessions)}</div>
            </div>
            <button type="button" className="sm ghost danger" onClick={() => up({ plans: s.plans.filter((x) => x.id !== p.id) })}>刪除</button>
          </li>
        ))}
      </ul>
      <form
        className="row wrap add-row"
        onSubmit={(e) => {
          e.preventDefault()
          const n = Number(sessions)
          const v = Number(price)
          if (!n || !v) return
          up({ plans: [...s.plans, { id: uid(), name: name.trim() || `${n} 堂`, sessions: n, total: mode === 'unit' ? v * n : v }] })
          setName('')
          setSessions('')
          setPrice('')
        }}
      >
        <input placeholder="名稱" value={name} onChange={(e) => setName(e.target.value)} />
        <span className="row"><input className="w-num" type="number" min={1} placeholder="堂數" value={sessions} onChange={(e) => setSessions(e.target.value)} /> 堂</span>
        <Segmented size="sm" value={mode} onChange={setMode} options={[['total', '總額'], ['unit', '單價']]} />
        <input className="w-money" type="number" min={0} placeholder="金額" value={price} onChange={(e) => setPrice(e.target.value)} />
        <button type="submit" className="sm">加入</button>
      </form>
      <p className="muted small">選「單價」會自動乘上堂數。方案存的一律是整包的總額。</p>
    </Section>
  )
}

function Tags() {
  const { settings: s, updateSettings: up, data, saveMany } = useStore()
  const [name, setName] = useState('')
  const [color, setColor] = useState(COLORS[0])
  async function del(id: string) {
    const used = data.students.filter((x) => x.tags.includes(id))
    if (!confirm(`刪除這個標籤？${used.length ? `會從 ${used.length} 位學生身上拿掉。` : ''}`)) return
    await up({ tags: s.tags.filter((t) => t.id !== id) })
    if (used.length) await saveMany('students', used.map((x) => ({ ...x, tags: x.tags.filter((t) => t !== id) })))
  }
  return (
    <Section id="tags" title="顏色標籤" sub={`學生標籤與篩選・${s.tags.length} 個`} icon="students">
      <p className="muted small">自己定義一組有顏色的標籤（減脂、產後、備賽…），貼在學生身上，學生名單就能照標籤篩選。</p>
      <div className="chips-row">
        {s.tags.map((t) => (
          <span key={t.id} className="row">
            <TagChip name={t.name} color={t.color} />
            <button type="button" className="sm ghost danger" aria-label={`刪除 ${t.name}`} onClick={() => del(t.id)}>✕</button>
          </span>
        ))}
      </div>
      <form
        className="row wrap add-row"
        onSubmit={(e) => {
          e.preventDefault()
          if (!name.trim()) return
          up({ tags: [...s.tags, { id: uid(), name: name.trim(), color }] })
          setName('')
          setColor(COLORS[(COLORS.indexOf(color) + 1) % COLORS.length])
        }}
      >
        <input placeholder="標籤名稱" value={name} onChange={(e) => setName(e.target.value)} />
        <span className="row">
          {COLORS.map((c) => (
            <button key={c} type="button" className={`swatch ${c === color ? 'on' : ''}`} style={{ background: c }} aria-label={`顏色 ${c}`} onClick={() => setColor(c)} />
          ))}
        </span>
        <button type="submit" className="sm">加入</button>
      </form>
    </Section>
  )
}

function DataCard() {
  const { snapshot, replaceAll, clearAll, toast } = useStore()
  const file = useRef<HTMLInputElement>(null)
  const [paste, setPaste] = useState<string | null>(null)

  const doImport = async (text: string) => {
    // 確認之前先完整驗證，任何一項不合格都不會動到目前的資料
    let snap: Snapshot
    try {
      snap = parseSnapshot(JSON.parse(text))
    } catch (e) {
      const reason = e instanceof SyntaxError ? '不是有效的 JSON 文字' : (e as Error).message
      alert(`匯入失敗：${reason}\n目前的資料沒有變動。`)
      return
    }
    const c = snap.data
    if (!confirm(`備份內含 ${c.students?.length ?? 0} 位學生、${c.lessons?.length ?? 0} 堂課、${c.payments?.length ?? 0} 筆收費、${c.leads?.length ?? 0} 筆名單。\n匯入會取代目前所有資料，確定？`)) return
    try {
      await replaceAll(snap)
      toast('已匯入備份')
      setPaste(null)
    } catch (e) {
      alert(`匯入失敗：${(e as Error).message}`)
    }
  }

  const exportFile = () => {
    const blob = new Blob([JSON.stringify(snapshot(), null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `coach-backup-${today()}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <Section id="data" title="資料" sub="備份、匯入與示範資料" icon="overview">
      <p className="muted small">{LOCAL_ONLY ? '資料只存在這台裝置的瀏覽器，清除瀏覽器資料就會不見，請定期匯出備份。匯出的 JSON 之後 iOS 版也能直接匯入。' : '資料存在後端的 SQLite 資料庫。還是建議偶爾匯出一份備份；匯出的 JSON 之後 iOS 版也能直接匯入。'}</p>
      <div className="row wrap">
        <button type="button" onClick={exportFile}>匯出檔案</button>
        <button type="button" onClick={() => file.current?.click()}>匯入檔案</button>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) await doImport(await f.text()); e.target.value = '' }} />
        <button type="button" onClick={async () => { await navigator.clipboard.writeText(JSON.stringify(snapshot())); toast('已複製備份文字') }}>複製備份文字</button>
        <button type="button" onClick={() => setPaste('')}>貼上備份文字</button>
      </div>
      {paste !== null && (
        <div className="form mt">
          <Field label="把備份文字貼在這裡">
            <textarea rows={4} value={paste} onChange={(e) => setPaste(e.target.value)} />
          </Field>
          <div className="row">
            <button type="button" className="primary sm" onClick={() => doImport(paste)}>匯入</button>
            <button type="button" className="ghost sm" onClick={() => setPaste(null)}>取消</button>
          </div>
        </div>
      )}
      <div className="row wrap mt">
        <button type="button" onClick={async () => { if (confirm('會清空目前的資料，再放入示範資料。')) { await replaceAll(buildDemo()); toast('已載入示範資料') } }}>載入示範資料</button>
        <button type="button" className="danger" onClick={async () => { if (confirm('清除所有資料？這個動作無法復原，建議先匯出備份。')) { await clearAll(); toast('已清除所有資料') } }}>清除所有資料</button>
      </div>
    </Section>
  )
}
