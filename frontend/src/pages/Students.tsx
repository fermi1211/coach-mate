import { useCallback, useMemo, useState } from 'react'
import { billingOf, studentGroup, studentStats, type StudentGroup } from '../calc'
import { StudentDetail } from '../detail'
import { PaymentForm, StudentForm } from '../forms'
import { useStore } from '../store'
import type { Student } from '../types'
import { Card, Empty, PageHead, Segmented, TagChip, useIntent } from '../ui'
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

  return (
    <>
      <PageHead
        title="學生"
        sub={`在檔 ${count('active') + count('renew')} 位（含待續約 ${count('renew')} 位）・封存 ${count('archived')} 位`}
        actions={<button type="button" className="primary" onClick={() => setEditing('new')}>＋ 新增學生</button>}
      />
      <input className="search" type="search" placeholder="找學生（姓名或電話）" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="toolbar">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[['active', '在檔'], ['renew', `待續約 ${count('renew')}`], ['archived', '封存'], ['all', '全部']]}
        />
      </div>
      {tagCounts.length > 0 && (
        <div className="chips-row">
          {tagCounts.map((tg) => (
            <button key={tg.id} type="button" className={`pill ${tag === tg.id ? 'on' : ''}`} style={{ ['--c' as string]: tg.color }} onClick={() => setTag(tag === tg.id ? undefined : tg.id)}>
              {tg.name} {tg.n}
            </button>
          ))}
        </div>
      )}

      {tab === 'active' && count('renew') > 0 && (
        <button type="button" className="card link-card" onClick={() => setTab('renew')}>
          <strong>已上完課，待續約</strong>
          <span className="muted">{count('renew')} 位 ›</span>
        </button>
      )}

      <Card title={{ active: '進行中', renew: '待續約', archived: '封存', all: '全部學生' }[tab]} extra={<span className="muted">{filtered.length} 位</span>}>
        {filtered.length === 0 ? (
          <Empty>{data.students.length === 0 ? '還沒有學生，按右上角「新增學生」開始' : '沒有符合的學生'}</Empty>
        ) : (
          <ul className="list">
            {filtered.map(({ st, stats }) => {
              const b = billingOf(st, settings)
              const single = b === 'single'
              const period = b === 'period'
              const idle = stats.lastLesson && !stats.nextLesson ? daysBetween(stats.lastLesson, t) : 0
              const periodLeft = period && stats.periodUntil ? daysBetween(t, stats.periodUntil) : null
              const lowWarn = b === 'package' && stats.remaining > 0 && stats.remaining <= settings.lowRemaining
              return (
                <li key={st.id} className="list-row student-row">
                  <span className="avatar" aria-hidden="true">{st.name.slice(-2)}</span>
                  <div className="grow">
                    <div className="row wrap">
                      <button type="button" className="link-btn" onClick={() => setViewing(st.id)}><strong>{st.name}</strong></button>
                      {st.substitute && <span className="badge muted">代課</span>}
                      {st.tags.map((id) => {
                        const tg = settings.tags.find((x) => x.id === id)
                        return tg && <TagChip key={id} name={tg.name} color={tg.color} />
                      })}
                      {lowWarn && <span className="badge warn">可能不續約</span>}
                      {periodLeft !== null && periodLeft >= 0 && periodLeft <= 7 && <span className="badge warn">包月剩 {periodLeft} 天</span>}
                      {idle >= settings.inactiveDays && !st.archived && <span className="badge muted">{idle} 天沒上課</span>}
                    </div>
                    <div className="muted small">
                      已上 {stats.totalAttended} 堂・課程價值 ${stats.value.toLocaleString()}
                      {stats.renewals > 0 ? `・續約 ${stats.renewals} 次` : ''}
                      {st.expiresOn ? `・${st.expiresOn} 到期` : ''}
                    </div>
                  </div>
                  <div className="student-right">
                    {single ? (
                      <span className="muted small">單堂制</span>
                    ) : period ? (
                      <span className={`remain ${periodLeft === null || periodLeft < 0 ? 'zero' : periodLeft <= 7 ? 'low' : ''}`}>
                        {stats.periodUntil ? <>包月至 <b>{stats.periodUntil.slice(5).replace('-', '/')}</b></> : '尚未包月'}
                      </span>
                    ) : (
                      <span className={`remain ${stats.remaining <= 0 ? 'zero' : lowWarn ? 'low' : ''}`}>
                        <b>{stats.remaining}</b> / {stats.periodTotal} 堂
                      </span>
                    )}
                    <div className="row">
                      <button type="button" className="sm" onClick={() => setViewing(st.id)}>詳情</button>
                      <button type="button" className="sm" onClick={() => setPaying(st.id)}>{single ? '記收費' : '續約'}</button>
                      <button type="button" className="sm" onClick={() => setEditing(st)}>編輯</button>
                    </div>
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
