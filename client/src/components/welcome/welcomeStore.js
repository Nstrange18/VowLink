import { useSyncExternalStore } from 'react'

// Whether this account can replay the welcome tour, and the request to replay it.
// Kept outside React so the event header and the wedding sidebar can both use it.
let available = false
const listeners = new Set()
export const setWelcomeAvailable = value => { if (value !== available) { available = value; listeners.forEach(listener => listener()) } }
const subscribe = listener => { listeners.add(listener); return () => listeners.delete(listener) }
export const useWelcomeAvailable = () => useSyncExternalStore(subscribe, () => available)

export const REPLAY_EVENT = 'vowlink:welcome-replay'
export const replayWelcomeTour = () => window.dispatchEvent(new Event(REPLAY_EVENT))

// Someone who has just answered the welcome should not be met by another automatic
// tour in the same visit. "Take Tour" buttons still work.
const QUIET_KEY = 'vowlink-tours-quiet'
export const CLOSE_TOURS_EVENT = 'vowlink:close-tours'
export const quietAutomaticTours = () => {
  try { sessionStorage.setItem(QUIET_KEY, '1') } catch { /* private browsing */ }
  window.dispatchEvent(new Event(CLOSE_TOURS_EVENT))
}
export const automaticToursQuiet = () => { try { return sessionStorage.getItem(QUIET_KEY) === '1' } catch { return false } }
