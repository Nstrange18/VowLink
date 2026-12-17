import { Icon } from '@iconify/react'
import { formatEventTime } from './eventTime'

// The icon follows what the organizer called the moment; anything else gets a clock.
const MOMENT_ICONS = [
  [/first dance|danc|party/i, 'lucide:disc-3'], [/music|dj|band|concert|perform/i, 'lucide:music'], [/cake|candle/i, 'lucide:cake'],
  [/cocktail|drink|toast/i, 'lucide:wine'], [/dinner|lunch|food|meal|brunch|breakfast|dessert|reception/i, 'lucide:utensils'], [/break|coffee|tea\b/i, 'lucide:coffee'],
  [/photo|picture/i, 'lucide:camera'], [/registration|check.?in/i, 'lucide:clipboard-check'], [/ceremony|vow|couple|bride|groom|wedding/i, 'lucide:heart'],
  [/keynote|speech|talk|remarks|session|panel|address/i, 'lucide:mic'], [/q\s?&\s?a|question/i, 'lucide:message-circle'], [/service|prayer|worship|fellowship/i, 'lucide:hand-heart'],
  [/network/i, 'lucide:users'], [/game|activit/i, 'lucide:party-popper'], [/welcome|arriv/i, 'lucide:door-open'], [/clos|farewell|depart|end\b/i, 'lucide:flag'],
]
const momentIcon = title => MOMENT_ICONS.find(([words]) => words.test(title))?.[1] || 'lucide:clock'

export function SchedulePreviewList({ items }) {
  return <ol className="event-schedule-list">{items.map((item, index) => <li key={index}>
    <span className="moment-icon" aria-hidden="true"><Icon icon={momentIcon(item.title)} /></span>
    <p className="event-schedule-time"><time dateTime={item.startTime}>{formatEventTime(item.startTime)}</time>{item.nextDay && <span>next day</span>}{item.endTime && <span>until {formatEventTime(item.endTime)}{item.endsNextDay && ' next day'}</span>}</p>
    <div className="moment-text"><h3>{item.title}</h3>
      {item.location && <p className="moment-place"><Icon icon="lucide:map-pin" aria-hidden="true" />{item.location}</p>}
      {item.description && <p className="moment-note">{item.description}</p>}</div>
  </li>)}</ol>
}
