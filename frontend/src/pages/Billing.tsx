import { useState } from 'react'
import { paymentsIn, salaryFor, venueCosts } from '../calc'
import { METHOD_LABEL, PAY_KIND_SHORT, PaymentForm } from '../forms'
import { useStore } from '../store'
import type { Payment } from '../types'
import { Avatar, Card, Empty, Icon, PageHead, Segmented, Stat, Tag, useNav } from '../ui'
import { addMonths, fmtMD, monthEnd, monthStart, money, PERIOD_LABELS, periodRange, sum, today, type Period } from '../util'

export default function Billing() {
  const { data, settings } = useStore()
  const { go } = useNav()
  const t = today()
  const [month, setMonth] = useState(monthStart(t))
  const [period, setPeriod] = useState<Period>('month')
  const [editing, setEditing] = useState<Payment | 'new' | null>(null)

  const mFrom = monthStart(t)
  const monthPays = paymentsIn(data, mFrom, monthEnd(t))
  const company = settings.workType === 'company'
  const hasCompany = company && data.students.some((s) => s.owner === 'company')
  const hasSelf = data.students.some((s) => s.owner === 'self')
  const sal = salaryFor(month, data, settings)
  const salFull = salaryFor(month, data, settings, true)
  const vc = venueCosts(t, data, settings)
  const selfIds = new Set(data.students.filter((s) => s.owner === 'self').map((s) => s.id))
  const selfIncome = sum(monthPays.filter((p) => selfIds.has(p.studentId)), (p) => p.amount)

  const [from, to] = periodRange(period)
  const list = paymentsIn(data, from, to).sort((a, b) => b.date.localeCompare(a.date))
  const nameOf = (id: string) => data.students.find((s) => s.id === id)?.name ?? '（已刪除）'

  const monthLabel = `${t.slice(0, 4)} 年 ${Number(t.slice(5, 7))} 月`
  const salMonthLabel = `${month.slice(0, 4)} 年 ${Number(month.slice(5, 7))} 月`

  return (
    <>
      <PageHead
        title="收費"
        sub={`${monthLabel} · 收入與${company ? '薪資試算' : '場地成本'}`}
        actions={<button type="button" className="primary" onClick={() => setEditing('new')}><Icon name="plus" size={17} /> 新增收費</button>}
      />

      <section className="card hero">
        <div>
          <div className="hero-label">本月收到</div>
          <div className="hero-value">{money(sum(monthPays, (p) => p.amount))}</div>
          <p>{monthPays.length} 筆收費 · {monthLabel}</p>
        </div>
        <div className="hero-aside">
          <div><small>累計收入</small><strong>{money(sum(data.payments, (p) => p.amount))}</strong></div>
          {hasCompany && <div><small>本月實拿（公司）</small><strong>{money(salaryFor(t, data, settings).total)}</strong></div>}
          {hasSelf && <div><small>本月淨收（自己接）</small><strong>{money(selfIncome - vc.total)}</strong></div>}
        </div>
      </section>

      <div className="panel-grid">
        <div className="stack">
          <Card
            title="收費紀錄"
            extra={<Segmented size="sm" label="收費期間" value={period} onChange={setPeriod} options={(['month', 'lastMonth', 'year', 'all'] as Period[]).map((p) => [p, PERIOD_LABELS[p]])} />}
          >
            {list.length === 0 ? (
              <Empty icon="billing" title="這段期間沒有收費紀錄" action={<button type="button" className="primary" onClick={() => setEditing('new')}><Icon name="plus" size={17} /> 新增收費</button>}>
                可從新增收費開始。
              </Empty>
            ) : (
              <ul className="list">
                {list.map((p) => (
                  <li key={p.id} className="list-row">
                    <Avatar name={nameOf(p.studentId)} tone="" />
                    <div className="grow">
                      <strong>{nameOf(p.studentId)}</strong>
                      <p>
                        {[fmtMD(p.date), `${PAY_KIND_SHORT[p.kind]}${p.sessions > 0 && p.kind === 'package' ? ` ${p.sessions} 堂` : ''}`, METHOD_LABEL[p.method], p.note].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <span className="amount">{money(p.amount)}</span>
                    <button type="button" className="sm" onClick={() => setEditing(p)}>編輯</button>
                  </li>
                ))}
              </ul>
            )}
            <p className="note">{list.length} 筆（全部 {data.payments.length} 筆）。要刪除收費，請按「編輯」後在表單裡刪除。</p>
          </Card>
        </div>

        <div className="stack">
          {company && (
            <Card
              title="薪資試算"
              extra={
                <div className="row">
                  <button type="button" className="square" aria-label="上個月" onClick={() => setMonth(addMonths(month, -1))}>‹</button>
                  <span className="muted small">{salMonthLabel}</span>
                  <button type="button" className="square" aria-label="下個月" onClick={() => setMonth(addMonths(month, 1))}>›</button>
                </div>
              }
            >
              <div className="stats two">
                <Stat value={money(sal.total)} label="已上課的部分" accent sub={`${sal.lessonCount} 堂・抽成 ${Math.round(sal.rate * 100)}%`} />
                <Stat value={money(salFull.total)} label="這個月排完" sub={`${salFull.lessonCount} 堂・抽成 ${Math.round(salFull.rate * 100)}%`} />
              </div>
              {salFull.lessonCount > sal.lessonCount && (
                <p className="note">
                  還有 {salFull.lessonCount - sal.lessonCount} 堂排了還沒上，全部上完會多 {money(Math.max(0, salFull.total - sal.total))}。
                  {salFull.rate > sal.rate && ` 上完會從 ${Math.round(sal.rate * 100)}% 跳到 ${Math.round(salFull.rate * 100)}%。`}
                </p>
              )}
              <dl className="kv">
                {settings.salary.mode !== 'sales' && (
                  <>
                    <dt>上課堂數</dt><dd>{sal.lessonCount} 堂{sal.nextTier && <span className="muted small">（再 {sal.nextTier.min - sal.lessonCount} 堂到 {sal.nextTier.rate}%）</span>}</dd>
                    <dt>課程收入</dt><dd>{money(sal.revenue)}</dd>
                    <dt>適用抽成</dt><dd>{Math.round(sal.rate * 100)}%</dd>
                    <dt>鐘點抽成</dt><dd>{money(sal.lessonPay)}</dd>
                  </>
                )}
                {settings.salary.mode !== 'lesson' && (
                  <>
                    <dt>本月簽約</dt><dd>{sal.salesCount} 筆・{money(sal.sales)}</dd>
                    <dt>業績獎金</dt><dd>{money(sal.bonus)} <span className="muted small">{sal.bonusLabel}</span></dd>
                  </>
                )}
                <dt>底薪</dt><dd>{money(sal.base)} <span className="muted small">{sal.baseNote}</span></dd>
                <dt className="strong">實拿合計</dt><dd className="strong">{money(sal.total)}</dd>
              </dl>
              {sal.nextSalesTier && settings.salary.mode !== 'lesson' && (
                <p className="note">再做 {money(sal.nextSalesTier.need)} 可以跳到「{sal.nextSalesTier.label}」。</p>
              )}
              <p className="note">依「設定 → 薪資規則」試算，只納入「算公司的」學生。</p>
            </Card>
          )}

          {hasSelf && (
            <Card title="場地成本與淨收" extra={<Tag tone="gray">{vc.count} 堂</Tag>}>
              {vc.rows.length === 0 ? (
                <Empty>這個月自己接的課還沒有場地成本{settings.venues.length === 0 && <>（先到<a onClick={() => go('settings')}>設定</a>加入場館）</>}</Empty>
              ) : (
                <ul className="list">
                  {vc.rows.map((r) => (
                    <li key={r.venue.id} className="list-row">
                      <div className="grow">
                        <strong>{r.venue.name}</strong>
                        <p>{r.count} 堂・{r.venue.costType === 'perLesson' ? `每堂 ${money(r.venue.costValue)}` : `抽課程收入 ${r.venue.costValue}%`}</p>
                      </div>
                      <span className="amount">{money(r.cost)}</span>
                    </li>
                  ))}
                  <li className="list-row">
                    <div className="grow">
                      <strong>本月淨收（自己接）</strong>
                      <p>扣除場地成本</p>
                    </div>
                    <span className="amount">{money(selfIncome - vc.total)}</span>
                  </li>
                </ul>
              )}
              <p className="note">缺席照算（人沒來場地還是租了），事先取消不算。</p>
            </Card>
          )}
        </div>
      </div>

      {editing && <PaymentForm payment={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </>
  )
}
