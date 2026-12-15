// Opening styles an organizer can choose (the server validates the same ids).
export const OPENINGS = [
  { id: 'classic', name: 'Classic Envelope', icon: 'lucide:mail', note: 'A sealed envelope guests tap to open. Best for weddings and formal celebrations.' },
  { id: 'modern', name: 'Modern Envelope', icon: 'lucide:mail-open', note: 'A clean, contemporary sleeve. Suits dinners, launches and parties.' },
  { id: 'digital', name: 'Digital Reveal', icon: 'lucide:scan-line', note: 'A short animated title that opens by itself. Made for conferences and tech events.' },
  { id: 'direct', name: 'Direct Open', icon: 'lucide:zap', note: 'No opening. Guests see the invitation straight away.' },
]
export const openingOf = settings => (OPENINGS.some(item => item.id === settings?.opening) ? settings.opening : 'direct')

const reducedMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
// The tail is enough to tell two invitations apart without storing a working link.
const visitKey = token => `vowlink-opened:${String(token || '').slice(-10)}`
const played = token => { try { return Boolean(sessionStorage.getItem(visitKey(token))) } catch { return false } }
export const rememberOpening = token => { try { sessionStorage.setItem(visitKey(token), '1') } catch { /* private mode: it may play again */ } }

// Plays once per visit. Guests who prefer less motion, guests with news to read
// (cancelled, postponed) and attendees arriving on the day go straight in.
export function shouldPlayOpening({ settings, token, lifecycle, response, days }) {
  if (openingOf(settings) === 'direct' || reducedMotion() || played(token)) return false
  if (lifecycle?.notice) return false
  return !(response && days !== null && days <= 0)
}
