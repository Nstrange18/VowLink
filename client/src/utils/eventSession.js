// Session identity deliberately excludes access tokens: refreshing one must not
// discard a workspace form. Refresh credentials distinguish separate sign-ins.
let signature
let version = 0
export function eventSessionVersion() {
  let owner = ''
  try {
    const user = JSON.parse(localStorage.getItem('user') || '{}')
    owner = user.id || user._id || ''
  } catch { /* An invalid stored profile is not an authenticated event session. */ }
  const next = localStorage.getItem('token') && owner
    ? JSON.stringify([owner, localStorage.getItem('refreshToken')]) : ''
  if (next !== signature) { signature = next; version += 1 }
  return next ? version : 0
}
export function notifyEventSessionChange() {
  // Also invalidate requests when the same account signs in again immediately.
  signature = undefined
  window.dispatchEvent(new Event('vowlink:event-session'))
}
export function subscribeEventSession(listener) {
  window.addEventListener('storage', listener)
  window.addEventListener('vowlink:event-session', listener)
  // A suspended/restored tab can miss storage events from another sign-in.
  // Recheck identity before its retained workspace tree becomes active again.
  window.addEventListener('pageshow', listener)
  window.addEventListener('focus', listener)
  document.addEventListener('visibilitychange', listener)
  return () => {
    window.removeEventListener('storage', listener)
    window.removeEventListener('vowlink:event-session', listener)
    window.removeEventListener('pageshow', listener)
    window.removeEventListener('focus', listener)
    document.removeEventListener('visibilitychange', listener)
  }
}
