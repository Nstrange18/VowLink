import { initials } from './eventFormat'
import { persona } from './eventCatalog'

// Brand imagery for an event: navy/gold florals for weddings, paper-cut
// confetti for birthdays. Purely decorative, so hidden from assistive tech.
export default function EventArt({ event, monogram = false }) {
  return <div aria-hidden="true">
    <div className={`event-art is-${persona(event.type)}`} />
    {monogram && <div className="event-art-monogram">{initials(event)}</div>}
  </div>
}
