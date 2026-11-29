import { useCallback, useEffect, useState } from 'react'
import { EVENT_KIND_LABEL, STATUS_LABEL, studentStats, weekOf } from '../calc'
import { EventForm, LessonForm } from '../forms'
import { useStore } from '../store'
import type { Lead, Lesson, LessonStatus, PersonalEvent } from '../types'
import { Card, Empty, PageHead, useIntent } from '../ui'
import { addDays, endTime, fmtMD, parseISO, today, weekdayOf, weekStart, WEEKDAYS } from '../util'

const STATUSES: LessonStatus[] = ['scheduled', 'attended', 'late', 'absent', 'deduct', 'cancelled']

export default function Schedule() {
  const { data, settings, save } = useStore()
  const t = today()
  const [day, setDay] = useState(t)
  const [editing, setEditing] = useState<Lesson | null>(null)
  const [creating, setCreating] = useState<Lesson['kind'] | null>(null)
  const [eventForm, setEventForm] = useState<PersonalEvent | 'new' | null>(null)
  useIntent('new', useCallback(() => setCreating('lesson'), []))
  // 每分鐘更新一次現在時間，檢測一結束就會出現成交詢問
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(id)
  }, [])
  /** 已標記出席，或課程完整的結束時間（日期＋時間，可跨午夜）已經過了 */
  const finished = (l: Lesson) => {
    if (l.status === 'attended' || l.status === 'late') return true
    if (l.status !== 'scheduled' && l.status !== 'absent') return false
    const end = parseISO(l.date)
    end.setMinutes(Number(l.start.slice(0, 2)) * 60 + Number(l.start.slice(3)) + l.duration)
    return end.getTime() <= now.getTime()
  }

  const ws = weekStart(day)
  const days = weekOf(ws)
  const inDay = (d: string) => data.lessons.filter((l) => l.date === d).sort((a, b) => a.start.localeCompare(b.start))
  const list = inDay(day)
  const eventsIn = (d: string) => data.events.filter((e) => e.date === d)
  // 課與個人行程依開始時間排在一起
  const items = [
    ...list.map((l) => ({ type: 'lesson' as const, start: l.start, l })),
    ...eventsIn(day).map((e) => ({ type: 'event' as const, start: e.start, e })),
  ].sort((a, b) => a.start.localeCompare(b.start))

  // 已上完但還沒回報結果的檢測（還沒開始或進行中的不問）
  const unresolved = data.lessons
    .filter((l) => l.kind === 'assessment' && finished(l))
    .map((l) => ({ l, lead: data.leads.find((x) => x.id === l.leadId) }))
    .filter((x): x is { l: Lesson; lead: Lead } => !!x.lead && !x.lead.assessmentResult && x.lead.status !== 'converted' && x.lead.status !== 'declined')

  const nameOf = (l: Lesson) =>
    (l.kind === 'lesson' ? data.students.find((s) => s.id === l.studentId)?.name : data.leads.find((x) => x.id === l.leadId)?.name) ?? '（已刪除）'

  const setStatus = (l: Lesson, status: LessonStatus) => save('lessons', { ...l, status })

  const resolve = (lead: Lead, r: NonNullable<Lead['assessmentResult']>) =>
    save('leads', { ...lead, assessmentResult: r, status: r === 'won' ? 'converted' : r === 'lost' ? 'declined' : 'assessed' })

  return (
    <>
      <PageHead
        title="課表"
        sub={`${ws} ～ ${addDays(ws, 6)}`}
        actions={
          <>
            <button type="button" onClick={() => setEventForm('new')}>個人行程</button>
            <button type="button" onClick={() => setCreating('assessment')}>排檢測</button>
            <button type="button" className="primary" onClick={() => setCreating('lesson')}>＋ 排課</button>
          </>
        }
      />

      {unresolved.map(({ l, lead }) => (
        <div key={l.id} className="banner question">
          <div className="grow">
            ❓ <strong>{lead.name}</strong> 的檢測成交了嗎？
            <div className="muted small">{l.date} {l.start}</div>
          </div>
          <div className="row wrap">
            <button type="button" className="sm primary" onClick={() => resolve(lead, 'won')}>成交</button>
            <button type="button" className="sm" onClick={() => resolve(lead, 'again')}>再約</button>
            <button type="button" className="sm" onClick={() => resolve(lead, 'lost')}>沒成交</button>
          </div>
        </div>
      ))}

      <div className="week-nav">
        <button type="button" className="ghost" onClick={() => setDay(addDays(day, -7))}>← 上一週</button>
        <button type="button" className="ghost" onClick={() => setDay(t)}>今天</button>
        <button type="button" className="ghost" onClick={() => setDay(addDays(day, 7))}>下一週 →</button>
      </div>
      <div className="week">
        {days.map((d, i) => {
          const n = inDay(d).filter((l) => l.status !== 'cancelled').length
          const ne = eventsIn(d).length
          return (
            <button key={d} type="button" className={`week-day ${d === day ? 'on' : ''} ${d === t ? 'today' : ''}`} onClick={() => setDay(d)}>
              <span className="wd">{WEEKDAYS[i]}</span>
              <span className="dd">{Number(d.slice(8))}</span>
              <span className="dots">
                {Array.from({ length: Math.min(n, 4) }, (_, k) => <i key={k} />)}
                {ne > 0 && <i className="ev" />}
              </span>
            </button>
          )
        })}
      </div>

      <Card title={`${day}　週${weekdayOf(day)}`} extra={<span className="muted">{list.filter((l) => l.status !== 'cancelled').length} 堂</span>}>
        {items.length === 0 ? (
          <Empty>
            {fmtMD(day)} 沒有課。<a onClick={() => setCreating('lesson')}>排一堂</a>
          </Empty>
        ) : (
          <ul className="list">
            {items.map((it) => {
              if (it.type === 'event') {
                const e = it.e
                return (
                  <li key={e.id} className="lesson event">
                    <div className="lesson-top">
                      <div className="grow">
                        <strong>{e.title}</strong> <span className="badge ev">{EVENT_KIND_LABEL[e.kind]}</span>
                        {e.seriesId && <span className="muted small"> ↻ 每週</span>}
                        <div className="muted small">{e.start}–{endTime(e.start, e.duration)}{e.note ? `　${e.note}` : ''}</div>
                      </div>
                      <button type="button" className="sm" onClick={() => setEventForm(e)}>編輯</button>
                    </div>
                  </li>
                )
              }
              const l = it.l
              const st = data.students.find((s) => s.id === l.studentId)
              const stats = st && studentStats(st, data, settings)
              const venue = settings.venues.find((v) => v.id === l.venueId)
              return (
                <li key={l.id} className={`lesson ${l.status === 'cancelled' ? 'cancelled' : ''}`}>
                  <div className="lesson-top">
                    <div className="grow">
                      <strong>{nameOf(l)}</strong>{' '}
                      {st?.substitute && <span className="badge muted">代課</span>}{' '}
                      <span className={`badge s-${l.status}`}>{l.kind === 'assessment' ? '檢測' : STATUS_LABEL[l.status]}</span>
                      {l.seriesId && <span className="muted small"> ↻ 每週</span>}
                      <div className="muted small">
                        {l.start}–{endTime(l.start, l.duration)}　{venue?.name ?? ''}{l.note ? `　${l.note}` : ''}
                      </div>
                    </div>
                    {stats && <span className={`muted small ${stats.remaining <= settings.lowRemaining ? 'warn-text' : ''}`}>剩 {stats.remaining} 堂</span>}
                    <button type="button" className="sm" onClick={() => setEditing(l)}>編輯</button>
                  </div>
                  <div className="status-row">
                    {(l.kind === 'lesson' ? STATUSES : (['scheduled', 'attended', 'absent', 'cancelled'] as LessonStatus[])).map((s) => (
                      <button key={s} type="button" className={`status-btn s-${s} ${l.status === s ? 'on' : ''}`} onClick={() => setStatus(l, s)}>
                        {STATUS_LABEL[s]}
                      </button>
                    ))}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
        <p className="muted small">已出席、遲到、扣課會扣一堂；缺席和取消不扣。檢測不扣堂數。個人行程不扣堂也不計薪，撞到課只會提醒。</p>
      </Card>

      {editing && <LessonForm lesson={editing} onClose={() => setEditing(null)} />}
      {eventForm && <EventForm event={eventForm === 'new' ? undefined : eventForm} date={day >= t ? day : t} onClose={() => setEventForm(null)} />}
      {creating && <LessonForm kind={creating} date={day >= t ? day : t} onClose={() => setCreating(null)} />}
    </>
  )
}
