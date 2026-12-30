import { toast } from '../../utils/toast'

// Form-level auth errors appear as one clear popup: a short title plus a hint.
// Field problems stay next to their fields.
export function authErrorToast(err, { title = 'Something went wrong', fallback = 'Please try again in a moment.' } = {}) {
  const status = err?.response?.status
  const message = err?.response?.data?.message || err?.response?.data?.error
  if (!err?.response) return toast.error("Can't reach VowLink", { description: 'Check your connection and try again.', toastId: 'auth-error' })
  if (status === 429) return toast.error('Too many attempts', { description: 'Please wait a few minutes and try again.', toastId: 'auth-error' })
  if (status >= 500) return toast.error(title, { description: 'Something went wrong on our side. Please try again in a moment.', toastId: 'auth-error' })
  return toast.error(title, { description: message || fallback, toastId: 'auth-error' })
}

export function signInErrorToast(err) {
  const status = err?.response?.status
  // Same wording for unknown email and wrong password, so the popup never reveals who has an account.
  if (status === 401 || status === 404) return toast.error('Incorrect email or password', { description: 'Check your login details and try again.', toastId: 'auth-error' })
  return authErrorToast(err, { title: "We couldn't sign you in" })
}
