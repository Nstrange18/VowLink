import { useState } from 'react'
import { Link } from 'react-router-dom'
import api from '../../utils/api'
import EventShell from './EventShell'
import AuthenticatedEventBoundary from './AuthenticatedEventBoundary'
import { DialogAlert } from './EventUi'
import { useEventScope } from './eventScope'
import { useConfirm } from '../../components/ui/alert-dialog'
import { notifyEventSessionChange } from '../../utils/eventSession'

const readUser = () => { try { return JSON.parse(localStorage.getItem('user')) || {} } catch { return {} } }

export default function EventAccountPage() {
  // Kept above the sign-in boundary, so the confirmation stays after the session ends.
  const [deleted, setDeleted] = useState(false)
  if (deleted) return <EventShell eyebrow="Account" title="Your account has been deleted" description="Your guest lists, replies and photos have been removed. Thank you for using VowLink.">
    <Link className="btn is-primary" to="/">Go to the home page</Link>
  </EventShell>
  return <AuthenticatedEventBoundary><Account onDeleted={() => setDeleted(true)} /></AuthenticatedEventBoundary>
}

function Account({ onDeleted }) {
  const isCurrent = useEventScope()
  const [user] = useState(readUser)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirm, confirmElement] = useConfirm()
  async function remove(event) {
    event.preventDefault(); setError('')
    const approved = await confirm({
      title: 'Delete your account for good?',
      description: 'Your events, guest lists, replies and photos will be removed, and guest links will stop working. This cannot be undone.',
      confirmLabel: 'Delete my account',
      cancelLabel: 'Keep my account',
      tone: 'danger',
    })
    if (!approved || !isCurrent()) return
    setBusy(true)
    try {
      await api.delete('/accounts', { data: { confirmPassword: password } })
      if (!isCurrent()) return
      onDeleted()
      for (const key of ['token', 'refreshToken', 'user']) localStorage.removeItem(key)
      notifyEventSessionChange()
    } catch (err) {
      if (!isCurrent()) return
      setError(err.response?.data?.message || 'We could not delete your account. Please try again.')
      setBusy(false)
    }
  }
  return <EventShell eyebrow="Account" title="Your account" description={[user.displayName, user.email].filter(Boolean).join(' · ')}>
    {confirmElement}
    <form className="event-panel event-form" onSubmit={remove}>
      <div className="event-form-heading"><h2>Delete account</h2><p>This removes your account and your events, including guest lists, replies and photos. Guest links stop working. Payment records are kept. Download anything you need first.</p></div>
      <label>Enter your password to confirm<input type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required disabled={busy} /></label>
      <DialogAlert title="Account not deleted">{error}</DialogAlert>
      <div className="event-create-actions"><Link className="btn" to="/events">Back to your events</Link><button type="submit" className="btn is-danger" disabled={busy || !password}>{busy ? 'Deleting…' : 'Delete my account'}</button></div>
    </form>
  </EventShell>
}
