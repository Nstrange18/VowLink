import { useCallback, useEffect, useRef, useState } from 'react'
import * as AlertDialogPrimitive from '@radix-ui/react-alert-dialog'
import { Icon } from '@iconify/react'
import './alert-dialog.css'

// shadcn/ui AlertDialog, styled for VowLink. Use for destructive or
// irreversible confirmations; Escape and Cancel always back out safely.
export const AlertDialog = AlertDialogPrimitive.Root
export const AlertDialogTrigger = AlertDialogPrimitive.Trigger
export function AlertDialogContent({ children, className = '', ...props }) {
  return <AlertDialogPrimitive.Portal>
    <AlertDialogPrimitive.Overlay className="vl-alert-overlay" />
    <AlertDialogPrimitive.Content className={`vl-alert ${className}`} {...props}>{children}</AlertDialogPrimitive.Content>
  </AlertDialogPrimitive.Portal>
}
export const AlertDialogHeader = ({ className = '', ...props }) => <div className={`vl-alert-header ${className}`} {...props} />
export const AlertDialogFooter = ({ className = '', ...props }) => <div className={`vl-alert-footer ${className}`} {...props} />
export const AlertDialogTitle = ({ className = '', ...props }) => <AlertDialogPrimitive.Title className={`vl-alert-title ${className}`} {...props} />
export const AlertDialogDescription = ({ className = '', ...props }) => <AlertDialogPrimitive.Description className={`vl-alert-description ${className}`} {...props} />
export const AlertDialogAction = ({ className = '', tone, ...props }) => <AlertDialogPrimitive.Action className={`vl-alert-button is-action${tone === 'danger' ? ' is-danger' : ''} ${className}`} {...props} />
export const AlertDialogCancel = ({ className = '', ...props }) => <AlertDialogPrimitive.Cancel className={`vl-alert-button is-cancel ${className}`} {...props} />

// Promise-based confirm: `if (!await confirm({ title, description })) return`.
// Render the returned element once in the component that asks.
export function useConfirm() {
  const [request, setRequest] = useState(null)
  const resolver = useRef(null)
  const confirm = useCallback(options => new Promise(resolve => {
    resolver.current?.(false)
    resolver.current = resolve
    setRequest(options)
  }), [])
  const settle = value => { resolver.current?.(value); resolver.current = null; setRequest(null) }
  const element = <AlertDialog open={Boolean(request)} onOpenChange={open => { if (!open) settle(false) }}>
    {request && <AlertDialogContent>
      <AlertDialogHeader>
        <span className={`vl-alert-icon${request.tone === 'danger' ? ' is-danger' : ''}`} aria-hidden="true"><Icon icon={request.icon || (request.tone === 'danger' ? 'lucide:trash-2' : 'lucide:circle-help')} /></span>
        <AlertDialogTitle>{request.title}</AlertDialogTitle>
        {request.description && <AlertDialogDescription>{request.description}</AlertDialogDescription>}
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>{request.cancelLabel || 'Cancel'}</AlertDialogCancel>
        <AlertDialogAction tone={request.tone} onClick={() => settle(true)}>{request.confirmLabel || 'Continue'}</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>}
  </AlertDialog>
  return [confirm, element]
}

// App-wide confirm for code outside a component tree that renders its own
// useConfirm element (older admin and settings screens). App mounts one host.
let showGlobalConfirm = null
export function confirmDialog(options) {
  return showGlobalConfirm ? showGlobalConfirm(options) : Promise.resolve(false)
}
export function ConfirmDialogHost() {
  const [confirm, element] = useConfirm()
  useEffect(() => {
    showGlobalConfirm = confirm
    return () => { if (showGlobalConfirm === confirm) showGlobalConfirm = null }
  }, [confirm])
  return element
}
