import { toast as sonner } from 'sonner'

// One toast API for the whole app, backed by the shadcn Sonner toaster.
// It keeps the call shapes the app already used (toastId, autoClose, update)
// so every existing message moved over unchanged.
const options = (input = {}) => {
  const { toastId, autoClose, render: _render, type: _type, isLoading: _isLoading, closeOnClick: _closeOnClick, draggable: _draggable, closeButton: _closeButton, hideProgressBar: _hideProgressBar, pauseOnHover: _pauseOnHover, theme: _theme, ...rest } = input
  const out = { ...rest }
  if (toastId !== undefined) out.id = toastId
  if (autoClose === false) out.duration = Infinity
  else if (typeof autoClose === 'number') out.duration = autoClose
  return out
}

const show = (kind) => (message, opts) => sonner[kind](message, options(opts))

export const toast = Object.assign((message, opts) => sonner(message, options(opts)), {
  success: show('success'),
  error: show('error'),
  info: show('info'),
  warning: show('warning'),
  warn: show('warning'),
  loading: show('loading'),
  message: show('message'),
  dismiss: (id) => sonner.dismiss(id),
  update: (id, { render, type, isLoading, ...opts } = {}) => {
    const kind = isLoading ? 'loading' : ['success', 'error', 'info', 'warning'].includes(type) ? type : type === 'warn' ? 'warning' : 'message'
    return sonner[kind](render, { ...options(opts), id })
  },
})

export default toast
