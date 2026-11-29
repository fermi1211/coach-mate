// 時間軸：總覽「今天的課」與課表的當日課程共用；可一併顯示個人行程
import { EVENT_KIND_LABEL, STATUS_LABEL, studentStats } from './calc'
import { useStore } from './store'
import type { Lesson, LessonStatus, PersonalEvent } from './types'
import { Tag, type Tone } from './ui'
import { endTime } from './util'

const STATUS_TONE: Record<LessonStatus, Tone> = {
  scheduled: 'blue', attended: 'green', late: 'amber', absent: 'red', deduct: 'violet', cancelled: 'gray',
}

const LESSON_STATUSES: LessonStatus[] = ['scheduled', 'attended', 'late', 'absent', 'deduct', 'cancelled']
const ASSESS_STATUSES: LessonStatus[] = ['scheduled', 'attended', 'absent', 'cancelled']

export function Timeline({
  lessons, onEdit, controls, events = [], onEditEvent,
}: { lessons: Lesson[]; onEdit: (l: Lesson) => void; controls?: boolean; events?: PersonalEvent[]; onEditEvent?: (e: PersonalEvent) => void }) {
  const { data, settings, save } = useStore()
  // 課與個人行程依開始時間排在一起
  const items = [
    ...lessons.map((l) => ({ start: l.start, l, e: undefined })),
    ...events.map((e) => ({ start: e.start, l: undefined, e })),
  ].sort((a, b) => a.start.localeCompare(b.start))
  return (
    <div className="timeline">
      {items.map(({ l, e }) => {
        if (e) {
          return (
            <div key={e.id} className="time-row">
              <div className="time-side">
                <b>{e.start}</b>
                <small>{endTime(e.start, e.duration)}</small>
              </div>
              <div className="event personal">
                <div className="event-top">
                  <div className="grow">
                    <div className="label-row">
                      <h3>{e.title}</h3>
                      <Tag tone="gray">{EVENT_KIND_LABEL[e.kind]}</Tag>
                    </div>
                    <p>{['個人行程', e.seriesId ? '每週重複' : '', e.note].filter(Boolean).join(' · ')}</p>
                  </div>
                  {onEditEvent && (
                    <div className="event-side">
                      <button type="button" className="sm" onClick={() => onEditEvent(e)}>編輯</button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )
        }
        if (!l) return null
        const st = data.students.find((s) => s.id === l.studentId)
        const lead = data.leads.find((x) => x.id === l.leadId)
        const name = (l.kind === 'lesson' ? st?.name : lead?.name) ?? '（已刪除）'
        const stats = st && studentStats(st, data, settings)
        const venue = settings.venues.find((v) => v.id === l.venueId)?.name
        const sub = [
          venue,
          l.kind === 'assessment' ? '檢測（不扣堂）' : stats ? `剩 ${stats.remaining} 堂` : '',
          l.seriesId ? '每週重複' : '',
          l.note,
        ].filter(Boolean).join(' · ')
        const statuses = l.kind === 'lesson' ? LESSON_STATUSES : ASSESS_STATUSES
        return (
          <div key={l.id} className="time-row">
            <div className="time-side">
              <b>{l.start}</b>
              <small>{endTime(l.start, l.duration)}</small>
            </div>
            <div className={`event ${l.status === 'cancelled' ? 'cancelled' : ''}`}>
              <div className="event-top">
                <div className="grow">
                  <div className="label-row">
                    <h3>{name}</h3>
                    {st?.substitute && <Tag tone="violet">代課</Tag>}
                    {l.kind === 'assessment' ? <Tag tone="violet">檢測</Tag> : <Tag tone={STATUS_TONE[l.status]}>{STATUS_LABEL[l.status]}</Tag>}
                    {l.kind === 'assessment' && l.status !== 'scheduled' && <Tag tone={STATUS_TONE[l.status]}>{STATUS_LABEL[l.status]}</Tag>}
                  </div>
                  {sub && <p>{sub}</p>}
                </div>
                <div className="event-side">
                  <button type="button" className="sm" onClick={() => onEdit(l)}>編輯</button>
                </div>
              </div>
              {controls && (
                <div className={`status-set ${statuses.length === 4 ? 'four' : ''}`} role="group" aria-label={`${name} 的課程狀態`}>
                  {statuses.map((s) => (
                    <button
                      key={s}
                      type="button"
                      aria-pressed={l.status === s}
                      className={`s-${s} ${l.status === s ? 'on' : ''}`}
                      onClick={() => save('lessons', { ...l, status: s })}
                    >
                      {STATUS_LABEL[s]}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
