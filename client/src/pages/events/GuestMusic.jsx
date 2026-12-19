import { useEffect, useRef, useState } from 'react'
import { Icon } from '@iconify/react'

// Background music on the guest page (December 2026). Nothing plays until the guest taps
// play, so browsers' autoplay rules are respected and the invitation, details and RSVP
// never depend on it. The file only starts downloading on that first tap.
export default function GuestMusic({ music, preview = false }) {
  const audio = useRef(null)
  const [state, setState] = useState('idle') // idle | loading | playing | paused | error
  const [muted, setMuted] = useState(false)
  useEffect(() => () => { audio.current?.pause(); audio.current = null }, [music?.url])
  // A hidden tab or a closed preview pauses the music.
  useEffect(() => {
    const onHide = () => { if (document.hidden && audio.current && !audio.current.paused) { audio.current.pause(); setState('paused') } }
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [])
  if (!music?.url) return null
  async function toggle() {
    if (!audio.current) {
      const element = new Audio()
      element.preload = 'auto'; element.loop = music.loop !== false; element.src = music.url
      element.addEventListener('ended', () => setState('paused'))
      element.addEventListener('error', () => setState('error'))
      audio.current = element
    }
    if (!audio.current.paused) { audio.current.pause(); setState('paused'); return }
    setState('loading')
    try { await audio.current.play(); setState('playing') } catch { setState('error') }
  }
  function toggleMute() {
    if (!audio.current) return
    audio.current.muted = !audio.current.muted
    setMuted(audio.current.muted)
  }
  const playing = state === 'playing'
  const label = state === 'error' ? 'Music unavailable' : playing ? 'Pause music' : state === 'loading' ? 'Loading music' : 'Play music'
  return <div className={`guest-music${preview ? ' is-preview' : ''}${playing ? ' is-playing' : ''}`} role="group" aria-label="Background music">
    <button type="button" className="guest-music-play" onClick={toggle} disabled={state === 'error'} aria-pressed={playing} aria-label={music.title ? `${label}: ${music.title}` : label} title={music.title || label}>
      <Icon icon={state === 'error' ? 'lucide:music-off' : playing ? 'lucide:pause' : state === 'loading' ? 'lucide:loader-circle' : 'lucide:music-2'} className={state === 'loading' ? 'is-spinning' : ''} aria-hidden="true" />
      <span className="guest-music-label">{playing ? 'Pause' : state === 'error' ? 'Unavailable' : 'Music'}</span>
      {playing && <span className="guest-music-bars" aria-hidden="true"><i /><i /><i /></span>}
    </button>
    {(playing || state === 'paused') && <button type="button" className="guest-music-mute" onClick={toggleMute} aria-pressed={muted} aria-label={muted ? 'Unmute music' : 'Mute music'} title={muted ? 'Unmute' : 'Mute'}>
      <Icon icon={muted ? 'lucide:volume-x' : 'lucide:volume-2'} aria-hidden="true" />
    </button>}
  </div>
}
