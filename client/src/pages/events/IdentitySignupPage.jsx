import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import api from '../../utils/api'
import EventShell from './EventShell'

export default function IdentitySignupPage() {
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event) {
    event.preventDefault()
    const form = event.currentTarget
    const values = Object.fromEntries(new FormData(form))
    if (values.password !== values.confirmPassword) { setError('Passwords do not match.'); form.elements.namedItem('confirmPassword').focus(); return }
    setBusy(true); setError('')
    try {
      const { data } = await api.post('/accounts/register', { displayName: values.displayName, email: values.email, phone: values.phone, password: values.password })
      localStorage.setItem('token', data.accessToken); localStorage.setItem('refreshToken', data.refreshToken)
      localStorage.setItem('user', JSON.stringify(data.user))
      navigate('/events', { replace: true })
    } catch (err) {
      setError(err.response?.data?.message || 'We could not create your account. Please retry.')
      const field = err.response?.data?.fields?.[0]
      if (field) form.elements.namedItem(field)?.focus()
    }
    finally { setBusy(false) }
  }
  return <EventShell step={1} eyebrow="Start with you" title="Good things start with a gathering." description="One account. A space for every occasion.">
    <div className="event-signup-layout"><aside className="event-welcome">
      <span className="event-monogram" aria-hidden="true">V</span>
      <h2>Make room for<br />your next memory.</h2>
      <p>A wedding together. A birthday for someone you love. Start with an account, then make the occasion your own.</p>
      <ol><li><strong>Create your account</strong><span>Just your details, for now.</span></li><li><strong>Choose your occasion</strong><span>Wedding or Birthday.</span></li><li><strong>Save the essentials</strong><span>Pick up where you left off.</span></li></ol>
    </aside>
    <form className="event-panel event-form" onSubmit={submit}>
      <div className="event-form-heading"><h2>Create your account</h2><p>Already registered? <Link to="/admin/login">Sign in</Link></p></div>
      {error && <p className="event-error" role="alert">{error}</p>}
      <label>Display name<input name="displayName" autoComplete="name" placeholder="Your name" required maxLength={160} /></label>
      <label>Email<input name="email" type="email" autoComplete="email" placeholder="you@example.com" required /></label>
      <label><span className="event-label-title">Phone <span>(optional)</span></span><input name="phone" type="tel" autoComplete="tel" maxLength={32} /></label>
      <div className="event-field-grid"><label>Password<input name="password" type="password" autoComplete="new-password" required minLength={6} aria-describedby="password-hint" /></label>
      <label>Confirm password<input name="confirmPassword" type="password" autoComplete="new-password" required minLength={6} /></label></div>
      <p id="password-hint" className="event-muted">Use at least 6 characters.</p>
      <button className="event-primary" disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</button>
      <p className="event-muted">Your account comes first. Event details come next.</p>
    </form>
    </div>
  </EventShell>
}
