import { LOCAL_ONLY } from '../api'
import { useState } from 'react'
import { consumes, conversion, inactive, lessonPrice, lowRemaining, paymentsIn, studentStats, takeHome } from '../calc'
import { LeadForm, LessonForm, StudentForm } from '../forms'
import { buildDemo } from '../demo'
import { useStore } from '../store'
import type { Lesson } from '../types'
import { Timeline } from '../Timeline'
import { Avatar, Card, Empty, Icon, PageHead, Segmented, Stat, Tag, useNav } from '../ui'
import { addDays, addMonths, fmtMD, monthEnd, monthStart, money, pct, sum, today, weekdayOf, weekStart } from '../util'

export default function Overview() {
  const { data } = useStore()
  if (data.students.length === 0) return <Welcome />
  return <Dashboard />
}

function Welcome() {
  const { go } = useNav()
  const { replaceAll, toast } = useStore()
  const [adding, setAdding] = useState(false)
  return (
    <>
      <PageHead
        eyebrow="開始使用"
        title="教練小幫手"
        sub="學生、課表、收費、客群分析，一個地方管完。"
        actions={<button type="button" className="primary" onClick={() => setAdding(true)}><Icon name="plus" size={17} /> 新增學生</button>}
      />
      <div className="callout">
        {LOCAL_ONLY
          ? '資料只存在這台裝置的瀏覽器，不會上傳到任何地方。換裝置前請到設定頁匯出備份。'
          : '資料存在後端資料庫（backend/coach.db），之後 iOS App 也能接同一份資料。'}
      </div>
      <Card title="先做這三件事">
        <ul className="list onboarding">
          <li className="list-row">
            <Avatar><Icon name="students" /></Avatar>
            <div>
              <h3>新增你的學生</h3>
              <p className="muted small">登記每堂費用與購買堂數。自訂欄位（性別、職業、生日…）填了才會進客群分析。</p>
            </div>
            <button type="button" className="primary" onClick={() => setAdding(true)}><Icon name="plus" size={17} /> 新增學生</button>
          </li>
          <li className="list-row">
            <Avatar><Icon name="schedule" /></Avatar>
            <div>
              <h3>排進課表</h3>
              <p className="muted small">1 小時／1.5 小時／自訂時長，可以每週重複。標記「已出席」就會自動扣堂。</p>
            </div>
            <button type="button" className="lnk" onClick={() => go('schedule')}>去課表 <span aria-hidden="true">›</span></button>
          </li>
          <li className="list-row">
            <Avatar><Icon name="settings" /></Avatar>
            <div>
              <h3>選擇計薪方式</h3>
              <p className="muted small">自己接案就收多少算多少；公司教練可以設抽成級距與業績獎金，收費頁會試算實拿。</p>
            </div>
            <button type="button" className="lnk" onClick={() => go('settings')}>去設定 <span aria-hidden="true">›</span></button>
          </li>
        </ul>
      </Card>
      <div className="panel-grid equal">
        <Card title="先看看示範資料">
          <p className="muted small">12 位學生、半年的課與 9 筆名單，每個功能都有東西可以看。隨時可以在設定頁清掉。</p>
          <button
            type="button"
            className="primary mt"
            onClick={async () => {
              if (!confirm('會清空目前的資料，再放入示範資料。')) return
              await replaceAll(buildDemo())
              toast('已載入示範資料')
            }}
          >
            載入示範資料
          </button>
        </Card>
        <Card title="資料會留著嗎？">
          <p className="muted small">
            {LOCAL_ONLY
              ? '會留在這台裝置的瀏覽器裡，但換手機、換電腦就看不到，清除瀏覽器資料也會不見。請定期到設定頁匯出 JSON 備份，換裝置時再匯入。'
              : '會。資料存在後端的 SQLite 資料庫，不受瀏覽器清除影響；換手機、換電腦打開同一個網址都看得到。'}
          </p>
        </Card>
      </div>
      {adding && <StudentForm onClose={() => setAdding(false)} />}
    </>
  )
}

function Dashboard() {
  const { data, settings } = useStore()
  const { go } = useNav()
  const t = today()
  const [range, setRange] = useState<'week' | 'month'>('week')
  const [offset, setOffset] = useState(0)
  const [editing, setEditing] = useState<Lesson | 'new' | null>(null)
  const [lessonFor, setLessonFor] = useState<string>()
  const [leadNew, setLeadNew] = useState(false)
  const [assessNew, setAssessNew] = useState(false)

  const ws = weekStart(t)
  const weekLessons = data.lessons.filter((l) => l.kind === 'lesson' && l.date >= ws && l.date <= addDays(ws, 6) && l.status !== 'cancelled')
  const th = takeHome(t, data, settings)
  const monthPays = paymentsIn(data, monthStart(t), monthEnd(t))
  const activeStudents = data.students.filter((s) => !s.archived)
  const upcoming = data.lessons.filter((l) => l.kind === 'lesson' && l.status === 'scheduled' && l.date >= t).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))
  const low = lowRemaining(data, settings)
  const idle = inactive(data, settings)
  const conv = conversion(data.leads)
  const monthLeads = data.leads.filter((l) => l.createdAt >= monthStart(t))
  const monthConv = conversion(monthLeads)
  const following = data.leads.filter((l) => !['converted', 'declined'].includes(l.status)).length

  // 這週／這個月
  const [from, to] =
    range === 'week'
      ? [addDays(ws, offset * 7), addDays(ws, offset * 7 + 6)]
      : [addMonths(monthStart(t), offset), monthEnd(addMonths(monthStart(t), offset))]
  const rl = data.lessons.filter((l) => l.date >= from && l.date <= to)
  const done = rl.filter(consumes)
  // 依上課當天有效的合約單價計算
  const price = (l: Lesson) => {
    const st = data.students.find((s) => s.id === l.studentId)
    return st ? lessonPrice(st, l.date, data) : 0
  }
  const pending = rl.filter((l) => l.kind === 'lesson' && l.status === 'scheduled').length
  const assessments = rl.filter((l) => l.kind === 'assessment' && l.status !== 'cancelled').length
  const unit = range === 'week' ? '週' : '個月'
  const periodTitle = offset === 0 ? `這${unit}課堂摘要` : offset === -1 ? `上${unit}課堂摘要` : range === 'week' ? `${fmtMD(from)}–${fmtMD(to)} 課堂摘要` : `${from.slice(0, 4)} 年 ${Number(from.slice(5, 7))} 月課堂摘要`

  const todays = data.lessons.filter((l) => l.date === t && l.status !== 'cancelled').sort((a, b) => a.start.localeCompare(b.start))

  return (
    <>
      <PageHead
        eyebrow="教練小幫手"
        title="總覽"
        sub={`${t.slice(0, 4)} 年 ${Number(t.slice(5, 7))} 月 ${Number(t.slice(8))} 日 · 星期${weekdayOf(t)}`}
        actions={<button type="button" className="primary" onClick={() => setEditing('new')}><Icon name="plus" size={17} /> 排課</button>}
      />
      <div className="stats five">
        <Stat value={`${weekLessons.length} 堂`} label="本週課堂" sub={`已上 ${weekLessons.filter(consumes).length} 堂`} />
        <Stat value={money(th.total)} label="本月實拿" accent sub={settings.workType === 'company' ? `鐘點 ${pct(th.salary.rate)}・${th.salary.lessonCount} 堂` : `扣場地 ${money(th.venueCost)}`} />
        <Stat value={money(sum(monthPays, (p) => p.amount))} label="本月收到" sub={`${monthPays.length} 筆收費`} />
        <Stat value={`${activeStudents.length} 位`} label="學生總數" sub={`${activeStudents.filter((s) => studentStats(s, data, settings).remaining > 0).length} 位還有堂數`} />
        <Stat value={`${upcoming.length} 堂`} label="待上課程" sub={upcoming[0] ? `最近 ${fmtMD(upcoming[0].date)}` : '—'} />
      </div>

      <div className="panel-grid">
        <div className="stack">
          <Card title="今天的課" extra={<button type="button" className="lnk" onClick={() => go('schedule')}>查看課表 <span aria-hidden="true">›</span></button>}>
            {todays.length === 0 ? (
              <Empty icon="schedule" title="今天沒有課" action={<button type="button" onClick={() => setEditing('new')}><Icon name="plus" size={17} /> 排課</button>}>休息一下，或幫學生排下一堂。</Empty>
            ) : (
              <Timeline lessons={todays} onEdit={setEditing} />
            )}
          </Card>

          <Card
            title={periodTitle}
            extra={
              <>
                <Segmented label="摘要區間" value={range} onChange={(v) => { setRange(v); setOffset(0) }} options={[['week', '週'], ['month', '月']]} />
                <button type="button" className="square" aria-label="往前" onClick={() => setOffset(offset - 1)}>‹</button>
                <button type="button" className="square" aria-label="往後" onClick={() => setOffset(offset + 1)}>›</button>
              </>
            }
          >
            <div className="stats three compact">
              <Stat value={`${done.length} 堂`} label="上到的課" sub={`${new Set(done.map((l) => l.studentId)).size} 位學生`} />
              <Stat value={money(sum(done, price))} label="課程收入" sub="照上課當天的合約單價" />
              <Stat value={money(sum(paymentsIn(data, from, to), (p) => p.amount))} label="收到的錢" sub="照收費日期" />
            </div>
            {(pending > 0 || assessments > 0) && (
              <p className="note">
                {pending > 0 ? `還有 ${pending} 堂排了沒上。` : ''}
                {assessments > 0 ? `${assessments} 場檢測（佔時段但不扣堂數）。` : ''}
              </p>
            )}
          </Card>
        </div>

        <div className="stack">
          <Card title="堂數快用完" extra={<Tag tone="amber">剩 {settings.lowRemaining} 堂以內</Tag>}>
            {low.length === 0 ? (
              <Empty>目前沒有人快用完</Empty>
            ) : (
              <ul className="list">
                {low.map(({ st, stats }) => (
                  <li key={st.id} className="list-row">
                    <Avatar name={st.name} />
                    <div className="grow">
                      <strong>{st.name}</strong>
                      <p>已上 {stats.totalAttended} 堂{st.expiresOn ? `・${st.expiresOn} 到期` : ''}</p>
                    </div>
                    <Tag tone={stats.remaining <= 0 ? 'red' : 'amber'}>剩 {stats.remaining} 堂</Tag>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="成交率" extra={<button type="button" className="lnk" onClick={() => go('analytics')}>查看分析 <span aria-hidden="true">›</span></button>}>
            <div className="stats two">
              <Stat value={pct(conv.rate)} label="累計成交率" sub={`${conv.won}／${conv.total} 筆`} />
              <Stat value={monthLeads.length ? pct(monthConv.rate) : '—'} label="本月名單轉換" sub={monthLeads.length ? `${monthConv.won}／${monthLeads.length} 筆` : '本月沒有新名單'} />
            </div>
            <p className="note">還有 {following} 位待追蹤。</p>
            <div className="row wrap mt">
              <button type="button" onClick={() => setLeadNew(true)}>新增潛在客群</button>
              <button type="button" onClick={() => setAssessNew(true)}>排檢測</button>
            </div>
          </Card>

          <Card title="太久沒上課" extra={<Tag tone="gray">{settings.inactiveDays} 天以上</Tag>}>
            {idle.length === 0 ? (
              <Empty>大家都有在上課 👍</Empty>
            ) : (
              <ul className="list">
                {idle.map(({ st, stats, days }) => (
                  <li key={st.id} className="list-row">
                    <div className="grow">
                      <strong>{st.name}</strong>
                      <p>{days} 天前・剩 {stats.remaining} 堂</p>
                    </div>
                    <button type="button" className="sm" onClick={() => setLessonFor(st.id)}>排課</button>
                  </li>
                ))}
              </ul>
            )}
            <p className="note">已經排好下一堂的人不會出現在這裡。天數門檻可以在<a onClick={() => go('settings')}>設定頁</a>修改。</p>
          </Card>
        </div>
      </div>

      {editing && <LessonForm lesson={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {lessonFor && <LessonForm studentId={lessonFor} onClose={() => setLessonFor(undefined)} />}
      {leadNew && <LeadForm onClose={() => setLeadNew(false)} />}
      {assessNew && <LessonForm kind="assessment" onClose={() => setAssessNew(false)} />}
    </>
  )
}
