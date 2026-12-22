import { scheduleShort } from './eventCatalog'
import { createContext, forwardRef, useContext, useId } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '@iconify/react'
import UiGlyph from './UiGlyph'

// Single source of truth for event workspace navigation. The desktop sidebar
// and the mobile/tablet drawer both render this, so they can never drift.
export const NAV_LABELS = event => ({ dashboard: 'Overview', settings: 'Event settings', plan: 'Plan & publishing', lifecycle: 'Status & data', guests: 'Guest management', invitation: 'Invitation builder', whatsapp: 'WhatsApp invitations', wishes: 'Wishes',
  schedule: scheduleShort(event?.type), faq: 'FAQ', gallery: 'Gallery', gifts: 'Gifts', seating: 'Seating', 'check-in': 'Check-in' })
export const NAV_GROUPS = [
  ['Event', [['dashboard', '', 'lucide:layout-dashboard'], ['settings', '/setup', 'lucide:settings-2'], ['plan', '/plan', 'lucide:sparkles'], ['lifecycle', '/lifecycle', 'lucide:archive']]],
  ['Guests', [['guests', '/guests', 'lucide:users'], ['invitation', '/invitation', 'lucide:mail-open'], ['whatsapp', '/whatsapp', 'lucide:send', 'whatsappCloud'], ['wishes', '/wishes', 'lucide:heart-handshake']]],
  ['Guest experience', [['schedule', '/schedule', 'lucide:calendar-clock'], ['faq', '/faq', 'lucide:messages-square'], ['gallery', '/gallery', 'lucide:images', 'gallery'], ['gifts', '/gifts', 'lucide:gift']]],
  ['Event day', [['seating', '/seating', 'lucide:armchair', 'seating'], ['check-in', '/check-in', 'lucide:scan-line', 'checkIn']]],
]
// Plans that include each locked tool (matches the server plan policy).
const INCLUDED_IN = { gallery: 'Plus and Pro', checkIn: 'Plus and Pro', seating: 'Pro', whatsappCloud: 'Pro' }
const lockNote = (feature, access) => access?.reason === 'decision_required' ? 'Not available yet'
  : access?.reason === 'upgrade_required' ? `Not in this event’s plan · ${INCLUDED_IN[feature]}` : `Included in ${INCLUDED_IN[feature]}`

// Lets links inside the drawer close it, whichever page renders them.
export const DrawerCloseContext = createContext(null)
export const EventNavGroups = forwardRef(function EventNavGroups({ id, view, event, data, showNotes = false }, activeRef) {
  const onNavigate = useContext(DrawerCloseContext) || undefined
  const labels = NAV_LABELS(event)
  const uid = useId()
  return NAV_GROUPS.map(([group, items]) => <section key={group} className="nav-group" aria-labelledby={`${uid}-${group.replace(/\s/g, '-')}`}>
    <h2 id={`${uid}-${group.replace(/\s/g, '-')}`}>{group}</h2>
    <ul>{items.map(([key, suffix, icon, feature]) => {
      const access = feature ? data?.features?.[feature] : null
      const locked = access && !access.available
      const label = key === 'plan' && data?.plan ? `Plan & publishing · ${data.plan.label}` : labels[key]
      return <li key={key}><Link ref={view === key ? activeRef : undefined} to={`/events/${id}${suffix}`} aria-current={view === key ? 'page' : undefined} onClick={onNavigate}
        aria-describedby={locked ? `${uid}-lock-${key}` : undefined}>
        <Icon icon={icon} aria-hidden="true" className="nav-icon" />
        <span className="nav-text"><span>{label}</span>{locked && showNotes && <small id={`${uid}-lock-${key}`}>{lockNote(feature, access)}</small>}</span>
        {locked && <><UiGlyph name="lock" className="nav-lock" />{!showNotes && <span id={`${uid}-lock-${key}`} className="sr-only">{lockNote(feature, access)}</span>}</>}
      </Link></li>
    })}</ul>
  </section>)
})
