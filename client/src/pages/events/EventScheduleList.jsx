import { formatEventTime } from './eventTime'

export function SchedulePreviewList({ items }) {
  return <ol className="event-schedule-list">{items.map((item, index) => <li key={index}><p className="event-schedule-time">{formatEventTime(item.startTime)}{item.endTime ? ` – ${formatEventTime(item.endTime)}` : ''}</p><div><h3>{item.title}</h3>{item.location && <p className="event-muted">{item.location}</p>}{item.description && <p>{item.description}</p>}</div></li>)}</ol>
}
