import { useCallback, useEffect, useState } from 'react'
import { weekOf } from '../calc'
import { EventForm, LessonForm } from '../forms'
import { useStore } from '../store'
import { Timeline } from '../Timeline'
import type { Lead, Lesson, PersonalEvent } from '../types'
import { Avatar, Card, Empty, Icon, PageHead, Stat, Tag, useIntent } from '../ui'
import { addDays, fmtMD, parseISO, today, weekdayOf, weekStart, WEEKDAYS } from '../util'

export default function Schedule() {
  const { data, save } = useStore()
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
  const dayEvents = eventsIn(day)

  // 已上完但還沒回報結果的檢測（還沒開始或進行中的不問）
  const unresolved = data.lessons
    .filter((l) => l.kind === 'assessment' && finished(l))
    .map((l) => ({ l, lead: data.leads.find((x) => x.id === l.leadId) }))
    .filter((x): x is { l: Lesson; lead: Lead } => !!x.lead && !x.lead.assessmentResult && x.lead.status !== 'converted' && x.lead.status !== 'declined')

  const resolve = (lead: Lead, r: NonNullable<Lead['assessmentResult']>) =>
    save('leads', { ...lead, assessmentResult: r, status: r === 'won' ? 'converted' : r === 'lost' ? 'declined' : 'assessed' })

  const active = (l: Lesson) => l.status !== 'cancelled'
  const weekLessons = data.lessons.filter((l) => l.kind === 'lesson' && l.date >= ws && l.date <= addDays(ws, 6) && active(l))
  const weekDone = weekLessons.filter((l) => ['attended', 'late', 'deduct'].includes(l.status)).length
  const dayTitle = day === t ? '今天的課' : `${fmtMD(day)} 星期${weekdayOf(day)}`

  return (
    <>
      <PageHead
        title="課表"
        sub={`${fmtMD(ws)} – ${fmtMD(addDays(ws, 6))} · 每週課程`}
        actions={
          <>
            <button type="button" onClick={() => setEventForm('new')}>個人行程</button>
            <button type="button" onClick={() => setCreating('assessment')}>排檢測</button>
            <button type="button" className="primary" onClick={() => setCreating('lesson')}><Icon name="plus" size={17} /> 排課</button>
          </>
        }
      />

      <section className="card calendar">
        <div className="cal-head">
          <div>
            <h2>{day.slice(0, 4)} 年 {Number(day.slice(5, 7))} 月</h2>
            <p>點選日期查看課程</p>
          </div>
          <div className="row">
            <button type="button" className="square" aria-label="上一週" onClick={() => setDay(addDays(day, -7))}>‹</button>
            <button type="button" onClick={() => setDay(t)}>今天</button>
            <button type="button" className="square" aria-label="下一週" onClick={() => setDay(addDays(day, 7))}>›</button>
          </div>
        </div>
        <div className="week">
          {days.map((d, i) => {
            const n = inDay(d).filter(active).length
            const ne = eventsIn(d).length
            return (
              <button
                key={d}
                type="button"
                className={`day ${d === day ? 'on' : ''} ${d === t ? 'today' : ''}`}
                aria-pressed={d === day}
                aria-label={`${fmtMD(d)} 星期${WEEKDAYS[i]}${d === t ? '（今天）' : ''}，${n} 堂${ne ? `、${ne} 個個人行程` : ''}`}
                onClick={() => setDay(d)}
              >
                <span>週{WEEKDAYS[i]}</span>
                <b>{Number(d.slice(8))}</b>
                <i aria-hidden="true">{Array.from({ length: Math.min(n, 3) }, (_, k) => <em key={k} />)}{ne > 0 && <em className="ev" />}</i>
              </button>
            )
          })}
        </div>
      </section>

      <div className="panel-grid">
        <div className="stack">
          <Card title={dayTitle} extra={<Tag>{list.filter(active).length} 堂</Tag>}>
            {list.length === 0 && dayEvents.length === 0 ? (
              <Empty icon="schedule" title="當天沒有安排" action={<button type="button" className="primary" onClick={() => setCreating('lesson')}><Icon name="plus" size={17} /> 排課</button>}>
                可以安排課程或檢測。
              </Empty>
            ) : (
              <>
                <Timeline lessons={list} onEdit={setEditing} controls events={dayEvents} onEditEvent={setEventForm} />
                <p className="note">已出席、遲到與扣課會扣堂。缺席、取消及檢測不扣堂。個人行程不扣堂也不計薪，撞到課只會提醒。</p>
              </>
            )}
          </Card>
        </div>
        <div className="stack">
          {unresolved.map(({ l, lead }) => (
            <section key={l.id} className="card prompt">
              <div className="row">
                <Avatar tone="amber">?</Avatar>
                <div className="grow">
                  <div className="prompt-title">{lead.name} 的檢測成交了嗎？</div>
                  <p>{fmtMD(l.date)} {l.start} · 已完成檢測</p>
                </div>
              </div>
              <div className="row wrap">
                <button type="button" className="primary" onClick={() => resolve(lead, 'won')}>成交</button>
                <button type="button" onClick={() => resolve(lead, 'again')}>再約</button>
                <button type="button" onClick={() => resolve(lead, 'lost')}>沒成交</button>
              </div>
            </section>
          ))}
          <Card title="這週" extra={<button type="button" className="sm" onClick={() => setCreating('assessment')}>排檢測</button>}>
            <div className="stats two">
              <Stat value={`${weekLessons.length} 堂`} label="課程" />
              <Stat value={`${weekDone} 堂`} label="已完成" />
            </div>
          </Card>
        </div>
      </div>

      {editing && <LessonForm lesson={editing} onClose={() => setEditing(null)} />}
      {eventForm && <EventForm event={eventForm === 'new' ? undefined : eventForm} date={day >= t ? day : t} onClose={() => setEventForm(null)} />}
      {creating && <LessonForm kind={creating} date={day >= t ? day : t} onClose={() => setCreating(null)} />}
    </>
  )
}
