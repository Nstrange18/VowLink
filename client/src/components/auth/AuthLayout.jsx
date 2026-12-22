import Wordmark from '../Wordmark'
import { Link } from 'react-router-dom'
import BrandMark from './BrandMark'
import './auth.css'

// Atelier split layout: an editorial brand panel beside the form. On small
// screens the panel collapses into a short banner above the card.
const OCCASIONS = ['Weddings', 'Birthdays', 'Anniversaries', 'Conferences', 'Dinners', 'Launches', 'Your own']

export default function AuthLayout({ title, description, eyebrow = 'VowLink', children, footer }) {
  return <main className="auth-page">
    <aside className="auth-showcase" aria-label="About VowLink">
      <Link to="/" className="auth-brand" aria-label="VowLink home"><BrandMark size={44} /><Wordmark className="auth-wordmark" /></Link>
      <div className="auth-showcase-copy">
        <p className="auth-kicker">Invitations · RSVPs · Guests · Vendors</p>
        <p className="auth-display">Every occasion, <em>beautifully</em> in hand.</p>
        <p className="auth-lede">Design the invitation, gather your guests and track every reply, for any kind of event.</p>
        <ul className="auth-occasions" aria-label="Kinds of events">{OCCASIONS.map(item => <li key={item}>{item}</li>)}</ul>
      </div>
      <div className="auth-showcase-mark" aria-hidden="true"><BrandMark size={260} /></div>
    </aside>
    <div className="auth-main">
      <section className="auth-card" aria-labelledby="auth-title">
        <header className="auth-heading"><p className="auth-eyebrow">{eyebrow}</p><h1 id="auth-title">{title}</h1>{description && <p>{description}</p>}</header>
        {children}
        {footer && <div className="auth-footer">{footer}</div>}
      </section>
      <p className="auth-legal"><Link to="/privacy">Privacy</Link><span aria-hidden="true">·</span><Link to="/terms">Terms</Link></p>
    </div>
  </main>
}
