import { LOCAL_ONLY } from '../api'
import { useState } from 'react'
import { consumes, conversion, inactive, lessonPrice, lowRemaining, paymentsIn, STATUS_LABEL, studentStats, takeHome } from '../calc'
import { LeadForm, LessonForm, StudentForm } from '../forms'
import { buildDemo } from '../demo'
import { useStore } from '../store'
import type { Lesson } from '../types'
import { Card, Empty, PageHead, Segmented, Stat, useNav } from '../ui'
import { addDays, addMonths, endTime, fmtDateLong, fmtDuration, fmtMD, monthEnd, monthStart, money, pct, sum, today, weekStart } from '../util'

export default function Overview() {
  const { data } = useStore()
  if (data.students.length === 0) return <Welcome />
  return <Dashboard />
}

function Welcome() {
  const { go } = useNav()
  const { replaceAll, toast } = useStore()
  const [adding, setAdding] = useState(false)
  const steps: [string, string, string, () => void][] = [
    ['新增你的學生', '姓名、每堂費用、購買堂數。自訂欄位（性別、職業、生日…）填了才會進客群分析', '新增學生', () => setAdding(true)],
    ['排課', '1 小時／1.5 小時／自訂時長，可以固定每週重複。課上完標「已出席」就自動扣一堂', '去課表', () => go('schedule')],
    ['設定你的計薪方式', '自己接案就收多少算多少；公司教練可以設抽成級距與業績獎金，收費頁會幫你試算實拿', '去設定', () => go('settings')],
  ]
  return (
    <>
      <PageHead title="教練小幫手" sub="學生、課表、收費、客群分析，一個地方管完" />
      <Card>
        <div className="banner">{LOCAL_ONLY ? '這是線上試用版：資料只存在這台裝置的瀏覽器，不會上傳到任何地方。從新增第一位學生開始就可以了。' : '資料存在你的後端資料庫裡（backend/coach.db），之後 iOS App 也能接同一份資料。從新增第一位學生開始就可以了。'}</div>
        <h2 className="mt">先做這三件事</h2>
        <ol className="steps">
          {steps.map(([t, d, b, fn], i) => (
            <li key={t}>
              <span className="step-no">{i + 1}</span>
              <div className="grow">
                <strong>{t}</strong>
                <p className="muted small">{d}</p>
              </div>
              <button type="button" className={i === 0 ? 'primary' : ''} onClick={fn}>{b}</button>
            </li>
          ))}
        </ol>
      </Card>
      <div className="grid-2">
        <Card title="想先看看長什麼樣子？">
          <p className="muted">載入一份示範資料（12 位學生、半年的課、9 筆名單），每個功能都有東西可以看。隨時可以在設定頁清掉，換成你自己的。</p>
          <button
            type="button"
            onClick={async () => {
              if (!confirm('會清空目前的資料，再放入示範資料。')) return
              await replaceAll(buildDemo())
              toast('已載入示範資料')
            }}
          >
            ↻ 載入示範資料
          </button>
        </Card>
        <Card title="資料會留著嗎？">
          <p className="muted">{LOCAL_ONLY ? '會留在這台裝置的瀏覽器裡，但換手機、換電腦就看不到，清除瀏覽器資料也會不見。請定期到設定頁匯出 JSON 備份，換裝置時再匯入。' : '會。資料存在後端的 SQLite 資料庫，不受瀏覽器清除影響；換手機、換電腦打開同一個網址都看得到。設定頁也能匯出 JSON 備份。'}</p>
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

  // 這禮拜／這個月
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

  const todays = data.lessons.filter((l) => l.date === t && l.status !== 'cancelled').sort((a, b) => a.start.localeCompare(b.start))
  const nameOf = (l: Lesson) => (l.kind === 'lesson' ? data.students.find((s) => s.id === l.studentId)?.name : data.leads.find((x) => x.id === l.leadId)?.name) ?? '（已刪除）'
  const venueOf = (id?: string) => settings.venues.find((v) => v.id === id)?.name

  return (
    <>
      <PageHead
        title="總覽"
        sub={fmtDateLong(t)}
        actions={<button type="button" className="primary" onClick={() => setEditing('new')}>＋ 排課</button>}
      />
      <div className="stats">
        <Stat value={<>{weekLessons.length}<small>堂</small></>} label="本週課堂" sub={`已上 ${weekLessons.filter(consumes).length} 堂`} />
        <Stat value={money(th.total)} label="本月實拿" accent sub={settings.workType === 'company' ? `鐘點 ${pct(th.salary.rate)}・${th.salary.lessonCount} 堂` : `扣場地 ${money(th.venueCost)}`} />
        <Stat value={money(sum(monthPays, (p) => p.amount))} label="本月收到" sub={`${monthPays.length} 筆`} />
        <Stat value={<>{activeStudents.length}<small>位</small></>} label="學生總數" sub={`${activeStudents.filter((s) => studentStats(s, data, settings).remaining > 0).length} 位還有堂數`} />
        <Stat value={<>{upcoming.length}<small>堂</small></>} label="待上課程" sub={upcoming[0] ? `最近 ${upcoming[0].date}` : '—'} />
      </div>

      <Card
        title={range === 'week' ? (offset === 0 ? '這禮拜' : `${fmtMD(from)}–${fmtMD(to)}`) : `${from.slice(0, 7)}`}
        extra={
          <div className="row">
            <Segmented size="sm" value={range} onChange={(v) => { setRange(v); setOffset(0) }} options={[['week', '週'], ['month', '月']]} />
            <button type="button" className="ghost sm" aria-label="往前" onClick={() => setOffset(offset - 1)}>‹</button>
            <button type="button" className="ghost sm" aria-label="往後" onClick={() => setOffset(offset + 1)}>›</button>
          </div>
        }
      >
        <div className="stats inner">
          <Stat value={<>{done.length}<small>堂</small></>} label="上到的課" sub={`${new Set(done.map((l) => l.studentId)).size} 位學生`} />
          <Stat value={money(sum(done, price))} label="課程收入" sub="照上課當天的合約單價" />
          <Stat value={money(sum(paymentsIn(data, from, to), (p) => p.amount))} label="收到的錢" sub="照收費日期" />
        </div>
        <p className="muted small">
          {pending > 0 ? `還有 ${pending} 堂排了沒上。` : ''}
          {assessments > 0 ? ` ${assessments} 場檢測（佔時段但不扣堂數）。` : ''}
        </p>
      </Card>

      <div className="grid-2">
        <Card title="今天的課" extra={<span className="muted">{todays.length} 堂</span>}>
          {todays.length === 0 ? (
            <Empty>今天沒有課，休息一下 ☕</Empty>
          ) : (
            <ul className="list">
              {todays.map((l) => (
                <li key={l.id} className="list-row">
                  <span className={`dot s-${l.status}`} />
                  <div className="grow">
                    <strong>{nameOf(l)}</strong> <span className={`badge s-${l.status}`}>{l.kind === 'assessment' ? '檢測' : STATUS_LABEL[l.status]}</span>
                    <div className="muted small">
                      {l.start}–{endTime(l.start, l.duration)}　{fmtDuration(l.duration)}　{venueOf(l.venueId) ?? ''}
                    </div>
                  </div>
                  <button type="button" className="sm" onClick={() => setEditing(l)}>編輯</button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="堂數快用完" extra={<span className="muted">剩 {settings.lowRemaining} 堂以內</span>}>
          {low.length === 0 ? (
            <Empty>目前沒有人快用完</Empty>
          ) : (
            <ul className="list">
              {low.map(({ st, stats }) => (
                <li key={st.id} className="list-row">
                  <div className="grow">
                    <strong>{st.name}</strong>
                    <div className="muted small">已上 {stats.totalAttended} 堂{st.expiresOn ? `・${st.expiresOn} 到期` : ''}</div>
                  </div>
                  <span className="warn-text">剩 {stats.remaining} 堂</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="成交率" extra={<span className="muted">{conv.won} / {conv.total} 筆名單</span>}>
          <div className="stats inner">
            <Stat value={pct(conv.rate)} label="累計成交率" sub={`${conv.won} / ${conv.total} 筆`} />
            <Stat value={monthLeads.length ? pct(monthConv.rate) : '—'} label="本月名單轉換" sub={monthLeads.length ? `${monthConv.won} / ${monthLeads.length} 筆` : '本月沒有新名單'} />
          </div>
          <p className="muted small">還有 {following} 位待追蹤，明細在「分析」頁。</p>
          <div className="row">
            <button type="button" onClick={() => setLeadNew(true)}>新增潛在客群</button>
            <button type="button" onClick={() => setAssessNew(true)}>排檢測</button>
          </div>
        </Card>

        <Card title="太久沒上課" extra={<span className="muted">{settings.inactiveDays} 天以上・{idle.length} 位</span>}>
          {idle.length === 0 ? (
            <Empty>大家都有在上課 👍</Empty>
          ) : (
            <ul className="list">
              {idle.map(({ st, stats, days }) => (
                <li key={st.id} className="list-row">
                  <div className="grow">
                    <strong>{st.name}</strong> <span className="warn-text small">{days} 天前</span>
                    <div className="muted small">上次上課 {stats.lastLesson}・剩 {stats.remaining} 堂</div>
                  </div>
                  <button type="button" className="sm" onClick={() => setLessonFor(st.id)}>排課</button>
                </li>
              ))}
            </ul>
          )}
          <p className="muted small">已經排好下一堂的人不會出現在這裡。天數門檻在<a onClick={() => go('settings')}>設定頁</a>可以改。</p>
        </Card>
      </div>

      {editing && <LessonForm lesson={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {lessonFor && <LessonForm studentId={lessonFor} onClose={() => setLessonFor(undefined)} />}
      {leadNew && <LeadForm onClose={() => setLeadNew(false)} />}
      {assessNew && <LessonForm kind="assessment" onClose={() => setAssessNew(false)} />}
    </>
  )
}
