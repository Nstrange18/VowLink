import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import api from '../../utils/api'
import { eventSessionVersion, subscribeEventSession } from '../../utils/eventSession'
import GuidedTour from '../GuidedTour'
import WelcomeDialog from './WelcomeDialog'
import { quietAutomaticTours, REPLAY_EVENT, setWelcomeAvailable } from './welcomeStore'

// Signed-in organizer pages only. Guests, ushers and the sign-in pages never load this.
const OWN_PAGES = /^\/(events(\/|$)|admin\/(?!login|forgot|reset))/
const HOME_PAGES = ['/events', '/admin/dashboard']

const tourSteps = wedding => [
  wedding
    ? { target: '[data-tour="welcome-wedding"]', title: 'Your wedding is right here', body: 'Open it any time from this page. Your guests, replies, seating and plan are exactly as you left them.' }
    : { target: '[data-tour="welcome-events"]', title: 'Your events are right here', body: 'Everything you are planning now lives on this page, with its guests, replies and plan.' },
  { target: '[data-tour="welcome-create"]', title: 'Plan something else too', body: 'Birthdays, conferences, dinners, a baby shower. Each new event gets its own guests, invitation and plan.' },
  { title: '88 invitation designs, on every plan', body: 'Romantic, playful, formal or bold, and you can preview any of them before you save.',
    items: [...(wedding ? ['For your wedding: open it, then Settings, then Design & Theme.'] : []), 'For any other event: open it, then Invitation builder.'] },
  { target: '[data-tour="welcome-account"]', title: 'Help is one tap away', body: 'Open this menu to contact us, or to see this tour again.' },
]

// Wait for the events list, so the first stop points at something.
const whenReady = (selector, done) => {
  const started = Date.now()
  const timer = window.setInterval(() => {
    if (document.querySelector(selector) || Date.now() - started > 8000) { window.clearInterval(timer); done() }
  }, 120)
  return () => window.clearInterval(timer)
}

export default function WelcomeHost() {
  const { pathname } = useLocation()
  const session = useSyncExternalStore(subscribeEventSession, eventSessionVersion)
  // A new sign-in starts from nothing, so one person's answer never shows for another.
  return session && OWN_PAGES.test(pathname) ? <Welcome key={session} pathname={pathname} /> : null
}

function Welcome({ pathname }) {
  const navigate = useNavigate()
  const [state, setState] = useState(null)
  const [stage, setStage] = useState('idle') // idle, waiting (for the events page), tour
  const path = pathname.replace(/\/+$/, '')
  const showing = Boolean(state?.show) && HOME_PAGES.includes(path)

  useEffect(() => {
    let active = true
    // A failure here only means no welcome this time; it must never get in the way.
    api.get('/accounts/welcome').then(({ data }) => { if (active) { setState(data); setWelcomeAvailable(Boolean(data?.available)) } }).catch(() => {})
    return () => { active = false; setWelcomeAvailable(false) }
  }, [])
  useEffect(() => { if (showing) quietAutomaticTours() }, [showing])

  const startTour = useCallback(() => { setStage('waiting'); if (path !== '/events') navigate('/events') }, [navigate, path])
  useEffect(() => {
    window.addEventListener(REPLAY_EVENT, startTour)
    return () => window.removeEventListener(REPLAY_EVENT, startTour)
  }, [startTour])
  useEffect(() => stage === 'waiting' && path === '/events' ? whenReady('[data-tour="welcome-create"]', () => setStage('tour')) : undefined, [stage, path])

  const answer = () => {
    setState(current => ({ ...current, show: false }))
    api.post('/accounts/welcome/seen').catch(() => {})
  }
  const wedding = Boolean(state?.wedding)
  const steps = useMemo(() => tourSteps(wedding), [wedding])
  return <>
    {showing && <WelcomeDialog wedding={wedding} onTour={() => { answer(); startTour() }} onDismiss={answer} onSkip={() => { answer(); navigate(wedding ? '/admin/dashboard' : '/events') }} />}
    <GuidedTour open={stage === 'tour' && path === '/events'} title="The new VowLink" steps={steps} onClose={() => setStage('idle')} />
  </>
}
