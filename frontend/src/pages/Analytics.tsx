import { useCallback, useState } from 'react'
import { conversion, distribution, LEAD_SOURCES, LEAD_STATUS_LABEL, ranking, SALES_KINDS, studentStats, yearly, type RankKind } from '../calc'
import MonthReview from './MonthReview'
import { LeadForm, StudentForm } from '../forms'
import { useStore } from '../store'
import type { Lead, Student } from '../types'

import { Avatar, Card, Empty, Icon, Meter, PageHead, Segmented, Stat, Tag, useIntent, type Tone } from '../ui'
import { money, PERIOD_LABELS, periodRange, pct, sum, today, uid, type Period } from '../util'

type Tab = 'review' | 'sales' | 'conversion' | 'leads' | 'demo' | 'rank' | 'year' | 'kpi'

export default function Analytics() {
  const { data } = useStore()
  const [tab, setTab] = useState<Tab>('review')
  const [leadForm, setLeadForm] = useState<Lead | 'new' | null>(null)
  useIntent('newLead', useCallback(() => { setTab('leads'); setLeadForm('new') }, []))

  return (
    <>
      <PageHead
        title="分析"
        sub={`在檔 ${data.students.filter((s) => !s.archived).length} 位學生 · ${data.leads.length} 筆名單`}
        actions={<button type="button" className="primary" onClick={() => setLeadForm('new')}><Icon name="plus" size={17} /> 新增名單</button>}
      />
      <Segmented
        label="分析類別"
        className="analysis-tabs"
        value={tab}
        onChange={setTab}
        options={[['review', '月回顧'], ['sales', '銷售'], ['conversion', '成交率'], ['leads', '名單'], ['demo', '客群'], ['rank', '排行榜'], ['year', '年度'], ['kpi', '指標']]}
      />
      <div className="stack">
        {tab === 'review' && <MonthReview />}
        {tab === 'sales' && <Sales />}
        {tab === 'conversion' && <Conversion />}
        {tab === 'leads' && <Leads onEdit={setLeadForm} />}
        {tab === 'demo' && <Demographics />}
        {tab === 'rank' && <Ranking />}
        {tab === 'year' && <Yearly />}
        {tab === 'kpi' && <Kpi />}
      </div>
      {leadForm && <LeadForm lead={leadForm === 'new' ? undefined : leadForm} onClose={() => setLeadForm(null)} />}
    </>
  )
}

function PeriodPicker({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  return <Segmented size="sm" label="期間" value={value} onChange={onChange} options={(['month', 'lastMonth', 'year', 'all'] as Period[]).map((p) => [p, PERIOD_LABELS[p]])} />
}

/** 排名清單：名次圓點、名字、說明、數值 */
function RankList({ rows }: { rows: { key: string; name: string; sub?: string; value: string; bar?: [number, number] }[] }) {
  return (
    <ol className="list">
      {rows.map((r, i) => (
        <li key={r.key} className="list-row">
          <span className={`rank-num ${i === 0 ? 'first' : ''}`}>{i + 1}</span>
          <div className="grow">
            <strong>{r.name}</strong>
            {r.sub && <p>{r.sub}</p>}
          </div>
          {r.bar && <div className="rank-bar"><Meter value={r.bar[0]} max={r.bar[1]} /></div>}
          <b className="amount">{r.value}</b>
        </li>
      ))}
    </ol>
  )
}

function Sales() {
  const { data } = useStore()
  const [period, setPeriod] = useState<Period>('month')
  const [from, to] = periodRange(period)
  const pays = data.payments.filter((p) => SALES_KINDS.includes(p.kind) && p.date >= from && p.date <= to)
  const amount = sum(pays, (p) => p.amount)
  const sessions = sum(pays, (p) => p.sessions)
  const buyers = new Map<string, { amount: number; sessions: number }>()
  for (const p of pays) {
    const b = buyers.get(p.studentId) ?? { amount: 0, sessions: 0 }
    buyers.set(p.studentId, { amount: b.amount + p.amount, sessions: b.sessions + p.sessions })
  }
  const top = [...buyers].sort((a, b) => b[1].amount - a[1].amount).slice(0, 5)
  return (
    <>
      <Card title="銷售" extra={<PeriodPicker value={period} onChange={setPeriod} />}>
        <div className="stats">
          <Stat value={money(amount)} label="銷售金額" accent sub={`${pays.length} 筆（含加購、包月）・${buyers.size} 位客人`} />
          <Stat value={`${sessions} 堂`} label="總共賣出" />
          <Stat value={sessions ? money(amount / sessions) : '—'} label="每堂均價" />
          <Stat value={pays.length ? money(amount / pays.length) : '—'} label="每筆均額" />
        </div>
        <p className="note">{period === 'all' ? '所有時間' : `${from} ～ ${to}`}</p>
      </Card>
      <Card title="這段期間買最多的" extra={<Tag tone="gray">{PERIOD_LABELS[period]}</Tag>}>
        {top.length === 0 ? (
          <Empty>這段期間沒有賣出堂數</Empty>
        ) : (
          <RankList rows={top.map(([id, v]) => ({ key: id, name: data.students.find((s) => s.id === id)?.name ?? '（已刪除）', sub: `${v.sessions} 堂`, value: money(v.amount) }))} />
        )}
      </Card>
    </>
  )
}

function Conversion() {
  const { data } = useStore()
  const conv = conversion(data.leads)
  const t = today()
  const monthLeads = data.leads.filter((l) => l.createdAt.slice(0, 7) === t.slice(0, 7))
  const mc = conversion(monthLeads)
  const following = data.leads.filter((l) => !['converted', 'declined'].includes(l.status)).length
  const assessments = data.lessons.filter((l) => l.kind === 'assessment' && l.status !== 'cancelled')
  const monthAssess = assessments.filter((l) => l.date.slice(0, 7) === t.slice(0, 7))
  const leadOf = (id?: string) => data.leads.find((x) => x.id === id)
  const won = monthAssess.filter((l) => leadOf(l.leadId)?.assessmentResult === 'won').length
  const lost = monthAssess.filter((l) => leadOf(l.leadId)?.assessmentResult === 'lost').length
  const again = monthAssess.filter((l) => leadOf(l.leadId)?.assessmentResult === 'again').length
  const sources = [...new Set([...LEAD_SOURCES, ...data.leads.map((l) => l.source)])]
    .map((s) => ({ s, ...conversion(data.leads.filter((l) => l.source === s)) }))
    .filter((x) => x.total)

  return (
    <div className="panel-grid">
      <Card title="成交率" extra={<Tag tone="gray">累計 {conv.total} 筆・成交 {conv.won} 位</Tag>}>
        <div className="stats three">
          <Stat value={pct(conv.rate)} label="累計成交率" accent sub={`${conv.won}／${conv.total} 筆`} />
          <Stat value={monthLeads.length ? pct(mc.rate) : '—'} label="本月名單轉換" sub={monthLeads.length ? `${mc.won}／${monthLeads.length} 筆` : '本月沒有新名單'} />
          <Stat value={`${following} 位`} label="還在追" sub="尚未轉正式" />
        </div>
        <h3>各來源成交率</h3>
        {sources.length === 0 ? <Empty>還沒有名單</Empty> : (
          <ul className="bars">
            {sources.map((x) => (
              <li key={x.s} className="barrow">
                <span className="bar-label">{x.s}</span>
                <Meter value={x.rate} max={1} />
                <strong>{x.won}／{x.total}</strong>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="檢測" extra={<Tag tone="gray">本月 {monthAssess.length} 場</Tag>}>
        <div className="stats three">
          <Stat value={`${monthAssess.length} 場`} label="本月檢測" />
          <Stat value={`${won} 位`} label="成交" />
          <Stat value={`${lost} 位`} label="沒成交" sub={again ? `另有 ${again} 位再約` : undefined} />
        </div>
        <p className="note">檢測結束後，課表頁會問你成交了沒。「再約」不算進成交率的分母。</p>
      </Card>
    </div>
  )
}

const LEAD_TONE: Record<Lead['status'], Tone> = { new: 'blue', contacted: 'violet', assessed: 'amber', converted: 'green', declined: 'gray' }

function Leads({ onEdit }: { onEdit: (l: Lead) => void }) {
  const { data } = useStore()
  const [converting, setConverting] = useState<Lead | null>(null)
  const [showDone, setShowDone] = useState(false)
  const closed = (l: Lead) => ['converted', 'declined'].includes(l.status)
  const list = data.leads.filter((l) => showDone || !closed(l)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  return (
    <Card
      title="潛在客群"
      extra={
        <label className="check">
          <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> 顯示已結案
        </label>
      }
    >
      {list.length === 0 ? (
        <Empty icon="analytics" title="沒有待追蹤的名單">按右上角「新增名單」開始記錄潛在客群。</Empty>
      ) : (
        <ul className="list">
          {list.map((l) => (
            <li key={l.id} className="list-row lead-row">
              <Avatar name={l.name} />
              <div className="grow">
                <div className="label-row">
                  <strong>{l.name}</strong>
                  <Tag tone={LEAD_TONE[l.status]}>{LEAD_STATUS_LABEL[l.status]}</Tag>
                </div>
                <p>{[l.createdAt, l.source, l.phone, l.note].filter(Boolean).join(' · ')}</p>
              </div>
              <div className="row-actions">
                <button type="button" className="sm" onClick={() => onEdit(l)}>編輯</button>
                {!closed(l) && <button type="button" className="sm" onClick={() => setConverting(l)}>轉為學生</button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="note">要更新追蹤進度，請按「編輯」修改「進度」。轉為學生後會自動標成「已成交」。</p>
      {converting && <ConvertLead lead={converting} onClose={() => setConverting(null)} />}
    </Card>
  )
}

function ConvertLead({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const { save, settings } = useStore()
  const draft: Student = {
    id: uid(), name: lead.name, phone: lead.phone, pricePerLesson: 1000,
    owner: settings.workType === 'company' ? 'company' : 'self', tags: [], fields: {},
    note: `來源：${lead.source}`, archived: false, createdAt: today(),
  }
  return (
    <StudentForm
      initial={draft}
      onSaved={(st) => save('leads', { ...lead, status: 'converted', assessmentResult: 'won', studentId: st.id })}
      onClose={onClose}
    />
  )
}

function Demographics() {
  const { data, settings } = useStore()
  const students = data.students.filter((s) => !s.archived)
  const { groups, total } = distribution(students, settings)
  if (groups.length === 0)
    return (
      <Card title="客群">
        <Empty icon="students" title="還沒有客群資料">學生的自訂欄位（性別、生日、職業…）填了才會出現在這裡。欄位可以在設定頁自己加。</Empty>
      </Card>
    )
  return (
    <div className="panel-grid equal">
      {groups.map((g) => {
        const max = Math.max(...g.rows.map((r) => r.count))
        return (
          <Card key={g.title} title={g.title}>
            <ul className="bars">
              {g.rows.map((r) => (
                <li key={r.label} className="barrow">
                  <span className="bar-label">{r.label}</span>
                  <Meter value={r.count} max={max} />
                  <strong>{r.count} 位 <span className="muted small">{pct(r.count / total)}</span></strong>
                </li>
              ))}
            </ul>
          </Card>
        )
      })}
    </div>
  )
}

function Ranking() {
  const { data } = useStore()
  const [kind, setKind] = useState<RankKind>('lessons')
  const [period, setPeriod] = useState<Period>('all')
  const [limit, setLimit] = useState<'5' | '10' | 'all'>('5')
  const [from, to] = periodRange(period)
  const rows = ranking(kind, from, to, data, limit === 'all')
  const shown = limit === 'all' ? rows : rows.slice(0, Number(limit))
  const max = rows[0]?.value ?? 0
  return (
    <Card title="排行榜" extra={<Tag tone="gray">在檔 {data.students.filter((s) => !s.archived).length} 位</Tag>}>
      <div className="filters-line">
        <Segmented size="sm" label="排名依據" value={kind} onChange={setKind} options={[['lessons', '上課最多'], ['spend', '消費最多'], ['attendance', '到課率最高'], ['bought', '買最多堂']]} />
        <PeriodPicker value={period} onChange={setPeriod} />
        <Segmented size="sm" label="顯示名次" value={limit} onChange={setLimit} options={[['5', '前 5 名'], ['10', '前 10 名'], ['all', '全部']]} />
      </div>
      {shown.length === 0 ? <Empty>這段期間沒有資料</Empty> : (
        <RankList rows={shown.map((r) => ({ key: r.st.id, name: r.st.name, value: r.display, bar: [r.value, max] }))} />
      )}
    </Card>
  )
}

function Yearly() {
  const { data, settings } = useStore()
  const [year, setYear] = useState(Number(today().slice(0, 4)))
  const months = yearly(year, data, settings)
  const prev = yearly(year - 1, data, settings)
  const tot = (m: typeof months, k: 'lessons' | 'income' | 'salary') => sum(m, (x) => x[k])
  const max = Math.max(1, ...months.map((m) => m.lessons))
  const active = months.filter((m) => m.lessons > 0)
  const busiest = [...months].sort((a, b) => b.lessons - a.lessons)[0]
  const richest = [...months].sort((a, b) => b.income - a.income)[0]
  const thisMonth = year === Number(today().slice(0, 4)) ? Number(today().slice(5, 7)) : 0
  const cmp = (k: 'lessons' | 'income' | 'salary') => {
    const a = tot(months, k), b = tot(prev, k)
    if (!b) return `${year - 1} 年沒有資料`
    const d = (a - b) / b
    return `${d >= 0 ? '↑' : '↓'} ${Math.abs(Math.round(d * 100))}%・${year - 1} 年 ${k === 'lessons' ? b + ' 堂' : money(b)}`
  }
  return (
    <>
      <Card
        title={`${year} 年`}
        extra={
          <>
            <button type="button" className="square" aria-label="前一年" onClick={() => setYear(year - 1)}>‹</button>
            <button type="button" className="square" aria-label="後一年" onClick={() => setYear(year + 1)}>›</button>
          </>
        }
      >
        <div className="stats three">
          <Stat value={`${tot(months, 'lessons')} 堂`} label="課堂數" sub={cmp('lessons')} />
          <Stat value={money(tot(months, 'income'))} label="收入" sub={cmp('income')} />
          {settings.workType === 'company' && <Stat value={money(tot(months, 'salary'))} label="預估薪資" sub={cmp('salary')} />}
        </div>
      </Card>
      <Card title="每月課堂數">
        <div className="year-chart" role="img" aria-label={`${year} 年每月課堂數：${months.map((m) => `${m.month} 月 ${m.lessons} 堂`).join('、')}`}>
          {months.map((m) => (
            <div key={m.month} className={m.month === thisMonth ? 'active' : ''} title={`${m.month} 月：${m.lessons} 堂，收入 ${money(m.income)}`}>
              <span>{m.lessons || ''}</span>
              <i style={{ height: `${(m.lessons / max) * 100}%` }} />
              <span>{m.month} 月</span>
            </div>
          ))}
        </div>
        <dl className="kv">
          <dt>最忙的月份</dt><dd>{busiest.lessons ? `${busiest.month} 月・${busiest.lessons} 堂` : '—'}</dd>
          <dt>收入最高</dt><dd>{richest.income ? `${richest.month} 月・${money(richest.income)}` : '—'}</dd>
          <dt>平均每月</dt><dd>{active.length ? `${(tot(months, 'lessons') / active.length).toFixed(1)} 堂` : '—'}</dd>
        </dl>
        <p className="note">平均只算有課的月份，沒開工的月份不拉低平均。</p>
      </Card>
    </>
  )
}

function Kpi() {
  const { data, settings } = useStore()
  const stats = data.students.map((s) => studentStats(s, data, settings))
  const buyers = stats.filter((s) => s.purchased > 0)
  return (
    <Card title="關鍵指標">
      <div className="stats three">
        <Stat value={`${data.students.length} 位`} label="總學生數" />
        <Stat value={money(sum(data.payments, (p) => p.amount))} label="總營收" accent />
        <Stat value={buyers.length ? `${(sum(buyers, (s) => s.purchased) / buyers.length).toFixed(1)} 堂` : '—'} label="平均購買堂數" />
        <Stat value={`${data.students.filter((s, i) => !s.archived && stats[i].remaining > 0).length} 位`} label="還有堂數的學生" />
        <Stat value={buyers.length ? `${(sum(buyers, (s) => s.renewals) / buyers.length).toFixed(1)} 次` : '—'} label="平均續約次數" />
        <Stat value={buyers.length ? money(sum(buyers, (s) => s.value) / buyers.length) : '—'} label="平均每位客單" />
      </div>
    </Card>
  )
}
