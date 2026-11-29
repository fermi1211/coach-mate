import { useCallback, useMemo, useState } from 'react'
import { billingOf, studentGroup, studentStats, type StudentGroup } from '../calc'
import { StudentDetail } from '../detail'
import { PaymentForm, StudentForm } from '../forms'
import { useStore } from '../store'
import type { Student } from '../types'
import { Avatar, Card, Empty, Icon, Meter, PageHead, Segmented, Tag, TagChip, useIntent } from '../ui'
import { daysBetween, today } from '../util'

type Tab = StudentGroup | 'all'

export default function Students() {
  const { data, settings } = useStore()
  const [q, setQ] = useState('')
  const [tab, setTab] = useState<Tab>('active')
  const [tag, setTag] = useState<string>()
  const [editing, setEditing] = useState<Student | 'new' | null>(null)
  const [paying, setPaying] = useState<string>()
  const [viewing, setViewing] = useState<string>()
  const viewed = data.students.find((s) => s.id === viewing)
  useIntent('new', useCallback(() => setEditing('new'), []))

  const rows = useMemo(
    () =>
      data.students
        .map((st) => {
          const stats = studentStats(st, data, settings)
          return { st, stats, group: studentGroup(st, stats, settings) }
        })
        .sort((a, b) => a.st.name.localeCompare(b.st.name, 'zh-Hant')),
    [data, settings],
  )
  const count = (g: StudentGroup) => rows.filter((r) => r.group === g).length
  const filtered = rows.filter(
    (r) =>
      (tab === 'all' || r.group === tab) &&
      (!tag || r.st.tags.includes(tag)) &&
      (!q || r.st.name.includes(q) || r.st.phone.includes(q)),
  )
  const t = today()

  const tagCounts = settings.tags.map((tg) => ({ ...tg, n: rows.filter((r) => !r.st.archived && r.st.tags.includes(tg.id)).length })).filter((x) => x.n)

  const shown = (n: number) => `${n} 位`
  return (
    <>
      <PageHead
        title="學生"
        sub={`在檔 ${count('active') + count('renew')} 位（含待續約 ${count('renew')} 位） · 封存 ${count('archived')} 位`}
        actions={<button type="button" className="primary" onClick={() => setEditing('new')}><Icon name="plus" size={17} /> 新增學生</button>}
      />
      <div className="student-tool">
        <label className="search">
          <Icon name="search" />
          <input type="search" aria-label="找學生" placeholder="搜尋姓名或電話" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <Segmented
          label="學生狀態"
          value={tab}
          onChange={setTab}
          options={[['active', '在檔'], ['renew', `待續約 ${count('renew')}`], ['archived', '封存'], ['all', '全部']]}
        />
      </div>
      {tagCounts.length > 0 && (
        <div className="chips-row" role="group" aria-label="標籤篩選">
          {tagCounts.map((tg) => (
            <button key={tg.id} type="button" className="filter" aria-pressed={tag === tg.id} onClick={() => setTag(tag === tg.id ? undefined : tg.id)}>
              {tg.name} <span className="num">{tg.n}</span>
            </button>
          ))}
        </div>
      )}

      {tab === 'active' && count('renew') > 0 && (
        <div className="banner warn-box">
          <span className="grow"><strong>{count('renew')} 位已上完課，待續約</strong></span>
          <button type="button" className="sm" onClick={() => setTab('renew')}>查看待續約</button>
        </div>
      )}

      <Card title={{ active: '進行中', renew: '待續約', archived: '封存', all: '全部學生' }[tab]} extra={<Tag tone="gray">{shown(filtered.length)}</Tag>}>
        {filtered.length === 0 ? (
          data.students.length === 0 ? (
            <Empty icon="students" title="還沒有學生" action={<button type="button" className="primary" onClick={() => setEditing('new')}><Icon name="plus" size={17} /> 新增學生</button>}>從新增第一位學生開始。</Empty>
          ) : (
            <Empty
              icon="students"
              title="沒有符合條件的學生"
              action={<button type="button" onClick={() => { setQ(''); setTag(undefined); setTab('all') }}>清除篩選</button>}
            >
              試試其他關鍵字或調整篩選。
            </Empty>
          )
        ) : (
          <ul className="list student-list">
            {filtered.map(({ st, stats }) => {
              const b = billingOf(st, settings)
              const single = b === 'single'
              const period = b === 'period'
              const periodLeft = period && stats.periodUntil ? daysBetween(t, stats.periodUntil) : null
              const idle = stats.lastLesson && !stats.nextLesson ? daysBetween(stats.lastLesson, t) : 0
              const lowWarn = b === 'package' && stats.remaining > 0 && stats.remaining <= settings.lowRemaining
              const info = [
                single ? '單堂制' : period ? '期限制' : '',
                `已上 ${stats.totalAttended} 堂`,
                stats.renewals > 0 ? `續約 ${stats.renewals} 次` : '',
                st.expiresOn ? `${st.expiresOn} 到期` : '',
              ].filter(Boolean).join(' · ')
              return (
                <li key={st.id} className="list-row">
                  <Avatar name={st.name} />
                  <div className="grow">
                    <div className="label-row">
                      <button type="button" className="link-btn" onClick={() => setViewing(st.id)}><strong>{st.name}</strong></button>
                      {st.substitute && <Tag tone="violet">代課</Tag>}
                      {st.tags.map((id) => {
                        const tg = settings.tags.find((x) => x.id === id)
                        return tg && <TagChip key={id} name={tg.name} color={tg.color} />
                      })}
                      {lowWarn && <Tag tone="amber">可能不續約</Tag>}
                      {periodLeft !== null && periodLeft >= 0 && periodLeft <= 7 && <Tag tone="amber">包月剩 {periodLeft} 天</Tag>}
                      {idle >= settings.inactiveDays && !st.archived && <Tag tone="gray">{idle} 天沒上課</Tag>}
                      {st.archived && <Tag tone="gray">封存</Tag>}
                    </div>
                    <p>{info}</p>
                  </div>
                  {single ? (
                    <div className="student-count">單堂制</div>
                  ) : period ? (
                    <div className={`student-count ${periodLeft === null || periodLeft < 0 ? 'zero' : periodLeft <= 7 ? 'low' : ''}`}>
                      {stats.periodUntil ? <>包月至 <b>{stats.periodUntil.slice(5).replace('-', '/')}</b></> : '尚未包月'}
                    </div>
                  ) : (
                    <div className={`student-count ${stats.remaining <= 0 ? 'zero' : lowWarn ? 'low' : ''}`}>
                      <b>{stats.remaining}</b> / {stats.periodTotal} 堂
                      <Meter value={stats.remaining} max={stats.periodTotal} tone={lowWarn || stats.remaining <= 0 ? 'amber' : undefined} />
                    </div>
                  )}
                  <div className="row-actions">
                    <button type="button" className="sm" onClick={() => setViewing(st.id)}>詳情</button>
                    <button type="button" className="sm" onClick={() => setPaying(st.id)}>{single ? '記收費' : '續約'}</button>
                    <button type="button" className="sm" onClick={() => setEditing(st)}>編輯</button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Card>

      {editing && <StudentForm student={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {viewed && <StudentDetail student={viewed} onClose={() => setViewing(undefined)} onEdit={() => { setViewing(undefined); setEditing(viewed) }} />}
      {paying && <PaymentForm studentId={paying} onClose={() => setPaying(undefined)} />}
    </>
  )
}
