import { Icon } from '@iconify/react'
import { Toaster as Sonner } from 'sonner'
import './sonner.css'

// The shadcn/ui Sonner toaster (same structure as Delobie's), themed for VowLink.
const Toaster = ({ theme = 'dark', ...props }) => (
  <Sonner
    theme={theme}
    className="toaster group vl-toaster"
    position="bottom-right"
    // Clear of sticky save bars and RSVP bars at the bottom of the page.
    offset={{ bottom: 92, right: 24 }}
    mobileOffset={{ bottom: 88, left: 12, right: 12 }}
    closeButton
    icons={{
      success: <Icon icon="lucide:circle-check" className="vl-toast-icon" />,
      info: <Icon icon="lucide:info" className="vl-toast-icon" />,
      warning: <Icon icon="lucide:triangle-alert" className="vl-toast-icon" />,
      error: <Icon icon="lucide:octagon-x" className="vl-toast-icon" />,
      loading: <Icon icon="lucide:loader-circle" className="vl-toast-icon vl-toast-spin" />,
    }}
    toastOptions={{ classNames: { toast: 'vl-toast', title: 'vl-toast-title', description: 'vl-toast-description', actionButton: 'vl-toast-action', cancelButton: 'vl-toast-cancel', closeButton: 'vl-toast-close' } }}
    {...props}
  />
)

export { Toaster }
