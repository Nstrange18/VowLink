import { useCallback, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { eventSessionVersion, subscribeEventSession } from '../../utils/eventSession'
import { EventScopeContext } from './eventScope'

function EventScope({ session, children }) {
  const mounted = useRef(false)
  useLayoutEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const isCurrent = useCallback(() => mounted.current && eventSessionVersion() === session, [session])
  return <EventScopeContext.Provider value={isCurrent}>{children}</EventScopeContext.Provider>
}

// The server authorizes the explicit workspace GET before any details render.
// Never resolve a legacy/default wedding here or share its profile as event data.
export default function AuthenticatedEventBoundary({ workspaceId = 'list', children }) {
  const location = useLocation()
  const session = useSyncExternalStore(subscribeEventSession, eventSessionVersion)
  if (!session) return <Navigate to="/admin/login" replace state={{ returnTo: location.pathname + location.search + location.hash }} />
  return <EventScope key={`${session}:${workspaceId}`} session={session}>{children}</EventScope>
}
