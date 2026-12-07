import { Link } from 'react-router-dom'
import './auth.css'

export default function AuthLayout({ title, description, children, footer }) {
  return <main className="auth-page">
    <nav className="auth-nav" aria-label="VowLink navigation">
      <Link to="/" className="auth-brand" aria-label="VowLink home"><img src="/vowlink-icon.svg" width="38" height="38" alt="" />VowLink</Link>
    </nav>
    <section className="auth-card" aria-labelledby="auth-title">
      <header className="auth-heading"><h1 id="auth-title">{title}</h1><p>{description}</p></header>
      {children}
      <div className="auth-footer">{footer}</div>
    </section>
    <p className="auth-legal"><Link to="/privacy">Privacy</Link><span aria-hidden="true">·</span><Link to="/terms">Terms</Link></p>
  </main>
}
