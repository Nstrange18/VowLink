import { Link } from 'react-router-dom'
import './eventSetup.css'

export default function EventShell({ eyebrow = 'Your events', title, description, step, children }) {
  const signedIn = Boolean(localStorage.getItem('token'))
  return <main className="event-onboarding">
    <div className="event-frame">
      <nav className="event-nav" aria-label="Account navigation">
        <Link to="/" className="event-brand"><img src="/vowlink-icon.svg" alt="" />VowLink</Link>
        {signedIn ? <><Link to="/events">Your events</Link>
          <Link to="/admin/login" onClick={() => { ['token', 'refreshToken', 'user'].forEach(key => localStorage.removeItem(key)) }}>Sign out</Link></> : <Link to="/admin/login">Sign in</Link>}
      </nav>
      {step && <ol className="event-progress" aria-label="Getting started">
        {['Your account', 'Choose an event', 'Event details'].map((label, index) => <li key={label} className={index + 1 <= step ? 'is-current' : ''} aria-current={index + 1 === step ? 'step' : undefined}><span>{index + 1 < step ? '✓' : index + 1}</span>{label}</li>)}
      </ol>}
      <header className="event-heading"><p className="event-eyebrow">{eyebrow}</p><h1>{title}</h1>{description && <p className="event-intro">{description}</p>}</header>
      {children}
    </div>
  </main>
}
