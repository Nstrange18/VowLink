import { useEffect, useId, useRef } from 'react'
import { toast } from './toast'

// Shows an error as a Sonner popup instead of an inline box. The popup stays
// while the error stands (with a Retry button when one is given) and closes
// as soon as the error clears.
export default function useErrorToast(error, { title = 'Something went wrong', retry, retryLabel = 'Retry' } = {}) {
  const id = useId()
  const retryRef = useRef(retry)
  useEffect(() => { retryRef.current = retry })
  const hasRetry = Boolean(retry)
  useEffect(() => {
    if (!error) return undefined
    const message = typeof error === 'string' ? error : String(error)
    toast.error(title, {
      id,
      description: message === title ? undefined : message,
      duration: hasRetry ? Infinity : 8000,
      ...(hasRetry ? { action: { label: retryLabel, onClick: () => retryRef.current?.() } } : {}),
    })
    return () => toast.dismiss?.(id)
  }, [error, title, hasRetry, retryLabel, id])
}
