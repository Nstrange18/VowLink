import { useEffect } from 'react'
import { useBlocker } from 'react-router-dom'

export default function useEventLeaveGuard(dirty, busy, isCurrent) {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => isCurrent() && (dirty || busy) && currentLocation.key !== nextLocation.key)
  useEffect(() => {
    if (!dirty && !busy) return
    const warn = event => { if (isCurrent()) { event.preventDefault(); event.returnValue = '' } }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, busy, isCurrent])
  return blocker
}
