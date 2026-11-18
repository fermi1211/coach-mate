import { useState } from 'react'
import { paymentsIn, salaryFor, venueCosts } from '../calc'
import { METHOD_LABEL, PAY_KIND_SHORT, PaymentForm } from '../forms'
import { useStore } from '../store'
import type { Payment } from '../types'
import { Card, Empty, PageHead, Segmented, Stat, useNav } from '../ui'
import { addMonths, monthEnd, monthStart, money, PERIOD_LABELS, periodRange, sum, today, type Period } from '../util'

export default function Billing() {
  const { data, settings, remove } = useStore()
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

  return (
    <>
      <PageHead
        title="收費"
        sub={`${t.slice(0, 7)}　本月 ${monthPays.length} 筆`}
        actions={<button type="button" className="primary" onClick={() => setEditing('new')}>＋ 新增收費</button>}
      />
      <div className="stats">
        <Stat value={money(sum(monthPays, (p) => p.amount))} label="本月收到" sub={`${monthPays.length} 筆`} />
        <Stat value={money(sum(data.payments, (p) => p.amount))} label="累計收入" sub={`${data.payments.length} 筆`} />
        {hasCompany && <Stat value={money(salaryFor(t, data, settings).total)} label="本月實拿（公司）" accent sub={settings.salary.baseSalary ? `底薪 ${money(settings.salary.baseSalary)}` : undefined} />}
        {hasSelf && <Stat value={money(selfIncome - vc.total)} label="本月淨收（自己接）" accent={!hasCompany} sub={`扣掉場地成本 ${money(vc.total)}`} />}
      </div>

      {hasSelf && (
        <Card title="場地成本" extra={<span className="muted">{t.slice(0, 7)}　{vc.count} 堂</span>}>
          {vc.rows.length === 0 ? (
            <Empty>這個月自己接的課還沒有場地成本{settings.venues.length === 0 && <>（先到<a onClick={() => go('settings')}>設定</a>加入場館）</>}</Empty>
          ) : (
            <ul className="list">
              {vc.rows.map((r) => (
                <li key={r.venue.id} className="list-row">
                  <div className="grow">
                    <strong>{r.venue.name}</strong>
                    <div className="muted small">
                      {r.count} 堂・{r.venue.costType === 'perLesson' ? `每堂 ${money(r.venue.costValue)}` : `抽課程收入 ${r.venue.costValue}%`}
                    </div>
                  </div>
                  <span>{money(r.cost)}</span>
                </li>
              ))}
              <li className="list-row total">
                <span className="grow">本月淨收</span>
                <strong>{money(selfIncome - vc.total)}</strong>
              </li>
            </ul>
          )}
          <p className="muted small">「本月收到」減掉這個月上的課的場地成本。缺席照算（人沒來場地還是租了），事先取消不算。</p>
        </Card>
      )}

      {company && (
        <Card
          title="本月薪資試算"
          extra={
            <div className="row">
              <button type="button" className="ghost sm" aria-label="上個月" onClick={() => setMonth(addMonths(month, -1))}>‹</button>
              <span>{month.slice(0, 4)} 年 {Number(month.slice(5, 7))} 月</span>
              <button type="button" className="ghost sm" aria-label="下個月" onClick={() => setMonth(addMonths(month, 1))}>›</button>
            </div>
          }
        >
          <p className="muted small">依「設定 → 薪資規則」計算，只算標成「算公司的」學生。</p>
          <div className="stats inner">
            <Stat value={money(sal.total)} label="已上課的部分" accent sub={`${sal.lessonCount} 堂・抽成 ${Math.round(sal.rate * 100)}%`} />
            <Stat value={money(salFull.total)} label="這個月排完" sub={`${salFull.lessonCount} 堂・抽成 ${Math.round(salFull.rate * 100)}%`} />
          </div>
          {salFull.lessonCount > sal.lessonCount && (
            <p className="muted small">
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
            <p className="muted small">再做 {money(sal.nextSalesTier.need)} 可以跳到「{sal.nextSalesTier.label}」。</p>
          )}
        </Card>
      )}

      <Card
        title="收費紀錄"
        extra={<span className="muted">{list.length} 筆（全部 {data.payments.length} 筆）</span>}
      >
        <div className="toolbar">
          <Segmented size="sm" value={period} onChange={setPeriod} options={(['month', 'lastMonth', 'year', 'all'] as Period[]).map((p) => [p, PERIOD_LABELS[p]])} />
        </div>
        {list.length === 0 ? (
          <Empty>這段期間沒有收費紀錄</Empty>
        ) : (
          <ul className="list">
            {list.map((p) => (
              <li key={p.id} className="list-row">
                <div className="grow">
                  <strong>{nameOf(p.studentId)}</strong>
                  <div className="muted small">
                    {p.date}　{METHOD_LABEL[p.method]}　{PAY_KIND_SHORT[p.kind]}{p.sessions > 0 && p.kind === 'package' ? ` ${p.sessions} 堂` : ''}{p.note ? `　${p.note}` : ''}
                  </div>
                </div>
                <strong>{money(p.amount)}</strong>
                <div className="row">
                  <button type="button" className="sm" onClick={() => setEditing(p)}>編輯</button>
                  <button type="button" className="sm ghost danger" onClick={() => confirm('刪除這筆收費？') && remove('payments', p.id)}>刪除</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {editing && <PaymentForm payment={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </>
  )
}
