import EventHeader from './EventHeader'
import { persona as personaOf } from './eventCatalog'
import './eventSetup.css'
import './eventStudio.css'

export default function EventShell({ eyebrow = 'Your events', title, description, step, persona, bare = false, currentEvent, drawerNav, sidebar, workspace, className = '', children }) {
  const content = <>
        {step && <ol className="event-progress" aria-label="Getting started">
          {['Your account', 'Choose an event', 'Event details'].map((label, index) => <li key={label} className={index + 1 <= step ? 'is-current' : ''} aria-current={index + 1 === step ? 'step' : undefined}><span>{index + 1 < step ? '✓' : index + 1}</span>{label}</li>)}
        </ol>}
        {!bare && <header className="event-heading"><p className="event-eyebrow">{eyebrow}</p><h1>{title}</h1>{description && <p className="event-intro">{description}</p>}</header>}
        {children}
  </>
  return <main className={`event-onboarding${persona ? ` persona-${personaOf(persona)}` : ''}${className ? ` ${className}` : ''}`}>
    <EventHeader currentEvent={currentEvent} drawerNav={drawerNav} workspace={workspace} />
    <div className="event-frame">
      {sidebar ? <div className="studio">{sidebar}<div className="studio-main">{content}</div></div> : content}
    </div>
  </main>
}
