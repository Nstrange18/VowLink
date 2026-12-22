import { createContext, useContext } from 'react'

export const EventScopeContext = createContext(null)
export function useEventScope() {
  const scope = useContext(EventScopeContext)
  if (!scope) throw new Error('Event pages require an authenticated event boundary')
  return scope
}
