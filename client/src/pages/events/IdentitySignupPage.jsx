import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import api from '../../utils/api'
import AuthLayout from '../../components/auth/AuthLayout'
import PasswordInput from '../../components/auth/PasswordInput'
import { authErrorToast } from '../../components/auth/authToast'
import { toast } from '../../utils/toast'
import { eventSessionVersion, notifyEventSessionChange } from '../../utils/eventSession'

export default function IdentitySignupPage() {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [mismatch, setMismatch] = useState(false)
  const submitting = useRef(false)
  const mounted = useRef(false)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  async function submit(event) {
    event.preventDefault()
    if (submitting.current) return
    const form = event.currentTarget
    const values = Object.fromEntries(new FormData(form))
    if (values.password !== values.confirmPassword) { setMismatch(true); toast.error('Passwords do not match', { description: 'Type the same password in both fields.', toastId: 'auth-error' }); form.elements.namedItem('confirmPassword').focus(); return }
    setMismatch(false)
    submitting.current = true
    const session = eventSessionVersion()
    setBusy(true)
    try {
      const { data } = await api.post('/accounts/register', { displayName: values.displayName, email: values.email, phone: values.phone, password: values.password })
      if (!mounted.current || eventSessionVersion() !== session) return
      localStorage.setItem('token', data.accessToken); localStorage.setItem('refreshToken', data.refreshToken)
      localStorage.setItem('user', JSON.stringify(data.user))
      notifyEventSessionChange()
      navigate('/events', { replace: true })
    } catch (err) {
      if (!mounted.current || eventSessionVersion() !== session) return
      authErrorToast(err, { title: "We couldn't create your account", fallback: 'Please check your details and try again.' })
      const field = err.response?.data?.fields?.[0]
      if (field) form.elements.namedItem(field)?.focus()
    }
    finally { submitting.current = false; if (mounted.current) setBusy(false) }
  }
  return <AuthLayout title="Create your account" description="Start with your details. Choose an event next." footer={<>Already have an account? <Link to="/admin/login">Sign in</Link></>}>
    <form className="auth-form" onSubmit={submit} aria-busy={busy}>
      <div className="auth-field"><label htmlFor="signup-name">Display name</label><input id="signup-name" name="displayName" autoComplete="name" placeholder="Your name" required maxLength={160} /></div>
      <div className="auth-field"><label htmlFor="signup-email">Email</label><input id="signup-email" name="email" type="email" autoComplete="email" placeholder="you@example.com" required /></div>
      <div className="auth-field"><label htmlFor="signup-phone">Phone <span className="auth-optional">(optional)</span></label><input id="signup-phone" name="phone" type="tel" autoComplete="tel" maxLength={32} /></div>
      <div className="auth-password-grid"><div className="auth-field"><label htmlFor="signup-password">Password</label><PasswordInput id="signup-password" name="password" autoComplete="new-password" required minLength={6} aria-describedby="password-hint" /></div>
      <div className="auth-field"><label htmlFor="signup-confirm">Confirm password</label><PasswordInput id="signup-confirm" label="confirm password" name="confirmPassword" autoComplete="new-password" required minLength={6} aria-invalid={mismatch} aria-describedby={mismatch ? 'signup-confirm-error' : undefined} />{mismatch && <p id="signup-confirm-error" className="auth-field-error">Passwords do not match.</p>}</div></div>
      <p id="password-hint" className="auth-hint">Use at least 6 characters.</p>
      <button className="auth-primary" disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</button>
    </form>
  </AuthLayout>
}
