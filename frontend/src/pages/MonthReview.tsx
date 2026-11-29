// 月度回顧：一個月一頁，可以往前後翻，跟上個月比較
import { useState, type ReactNode } from 'react'
import { LESSON_STATUSES, monthReview, STATUS_LABEL } from '../calc'
import { useStore } from '../store'
import { Bar, Card, Empty, Stat } from '../ui'
import { addMonths, money, monthStart, pct, today } from '../util'

/** 跟上個月比：+12% / −3 堂 */
function Delta({ now, prev, unit = '', asMoney }: { now: number; prev: number; unit?: string; asMoney?: boolean }) {
  const d = now - prev
  if (!prev && !now) return null
  if (d === 0) return <span className="muted">與上月持平</span>
  const text = asMoney ? money(Math.abs(d)) : `${Math.round(Math.abs(d) * 10) / 10}${unit}`
  return <span className={d > 0 ? 'up' : 'down'}>{d > 0 ? '▲' : '▼'} {text}（比上月）</span>
}

export default function MonthReview() {
  const { data, settings } = useStore()
  const thisMonth = monthStart(today())
  const [month, setMonth] = useState(thisMonth)
  const r = monthReview(month, data, settings)
  const p = monthReview(addMonths(month, -1), data, settings)
  const total = LESSON_STATUSES.reduce((a, k) => a + r.byStatus[k], 0)
  const label = `${month.slice(0, 4)} 年 ${Number(month.slice(5, 7))} 月`
  const nameOf = (id?: string) => data.students.find((x) => x.id === id)?.name

  const nav: ReactNode = (
    <div className="row">
      <button type="button" className="ghost sm" aria-label="上個月" onClick={() => setMonth(addMonths(month, -1))}>‹</button>
      <span>{label}</span>
      <button type="button" className="ghost sm" aria-label="下個月" onClick={() => setMonth(addMonths(month, 1))} disabled={month >= thisMonth}>›</button>
      {month !== thisMonth && <button type="button" className="ghost sm" onClick={() => setMonth(thisMonth)}>本月</button>}
    </div>
  )

  return (
    <>
      <Card title="月度回顧" extra={nav}>
        <p className="muted small">{r.from} ～ {r.to}{month === thisMonth ? '（本月還在進行中）' : ''}</p>
        <div className="stats inner">
          <Stat value={`${r.lessonCount} 堂`} label="上課堂數" accent sub={<Delta now={r.lessonCount} prev={p.lessonCount} unit=" 堂" />} />
          <Stat value={money(r.income)} label="收到的錢" sub={<Delta now={r.income} prev={p.income} asMoney />} />
          <Stat value={money(r.sales)} label="銷售（賣出的課）" sub={<Delta now={r.sales} prev={p.sales} asMoney />} />
          <Stat value={money(r.takeHome)} label="實拿／淨收" sub={<Delta now={r.takeHome} prev={p.takeHome} asMoney />} />
        </div>
        <dl className="kv">
          <dt>上課時數</dt><dd>{Math.round(r.hours * 10) / 10} 小時・{r.activeStudents} 位學生有上課</dd>
          <dt>出席率</dt><dd>{r.attendance ? pct(r.attendance) : '—'} <span className="muted small">（出席＋遲到 ÷ 已結束的課，不含取消）</span></dd>
          <dt>成交</dt><dd>新合約 {r.newContracts} 筆・續約 {r.renewals} 筆・加購 {r.addons} 筆</dd>
          <dt>收費筆數</dt><dd>{r.payCount} 筆</dd>
          <dt>檢測</dt><dd>{r.assessments} 場</dd>
          <dt>個人行程</dt><dd>{r.events} 個</dd>
        </dl>
      </Card>

      <div className="grid-2">
        <Card title="出缺勤" extra={<span className="muted">{total} 堂</span>}>
          {total === 0 ? (
            <Empty>這個月沒有排課</Empty>
          ) : (
            <ul className="bars">
              {LESSON_STATUSES.filter((k) => r.byStatus[k] > 0 || k === 'cancelled').map((k) => (
                <li key={k} className={`s-${k}`}>
                  <span className="bar-label">{STATUS_LABEL[k]}</span>
                  <Bar value={r.byStatus[k]} max={total} color="var(--s)" />
                  <span className="muted small">{r.byStatus[k]}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="上最多課的學生">
          {r.top.length === 0 ? (
            <Empty>這個月還沒有上課紀錄</Empty>
          ) : (
            <ol className="rank">
              {r.top.map(({ st, n }, i) => (
                <li key={st.id}>
                  <span className="rank-no">{i + 1}</span>
                  <span className="grow">{st.name}</span>
                  <strong>{n} 堂</strong>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>

      <Card title="新學生" extra={<span className="muted">{r.newStudents.length} 位・介紹來的 {r.referred.length} 位</span>}>
        {r.newStudents.length === 0 ? (
          <Empty>這個月沒有新學生</Empty>
        ) : (
          <ul className="list compact">
            {r.newStudents.map((st) => (
              <li key={st.id} className="list-row">
                <strong className="grow">{st.name}</strong>
                <span className="muted small">{st.createdAt}{st.referrerId ? `・${nameOf(st.referrerId) ?? '（已刪除）'} 介紹` : ''}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}
