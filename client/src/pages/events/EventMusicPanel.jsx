import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import { toast } from '../../utils/toast'
import { useConfirm } from '../../components/ui/alert-dialog'
import { CURATED_SOUNDTRACKS } from '../../components/settings/soundtracks'
import { readImage } from './EventContentEditors'

// Music & audio for an event invitation, the same option the original wedding dashboard
// has (Plus and Pro). Each change saves straight away on its own route, like the photo.
// Guests always start the music themselves.
const AUDIO_LIMIT = 15 * 1024 * 1024
const AUDIO_FILE = /\.(mp3|m4a|aac|ogg|oga|opus|wav)$/i

export default function EventMusicPanel({ event, music, plan, isCurrent, onSaved, number }) {
  const [busy, setBusy] = useState(false)
  const [title, setTitle] = useState(music?.title || '')
  const [previewing, setPreviewing] = useState('')
  const player = useRef(null)
  const fileInput = useRef(null)
  const [confirm, confirmElement] = useConfirm()
  const included = Boolean(plan?.music)
  useEffect(() => { setTitle(music?.title || '') }, [music?.title, music?.url])
  useEffect(() => () => player.current?.pause(), [])
  function preview(url) {
    if (previewing === url) { player.current?.pause(); setPreviewing(''); return }
    player.current?.pause()
    const element = new Audio(url)
    element.addEventListener('ended', () => setPreviewing(''))
    element.play().then(() => setPreviewing(url)).catch(() => { setPreviewing(''); toast.error('Could not play this track', { description: 'Check your connection and try again.' }) })
    player.current = element
  }
  async function send(request, success) {
    setBusy(true)
    try {
      const response = await request()
      if (!isCurrent()) return
      if (response.data.event.id !== event.id) throw new Error('Unexpected event response')
      onSaved(response)
      if (success) toast.success(success, { description: 'Guests can start it with the music button on their invitation.' })
    } catch (err) { if (isCurrent()) toast.error('Music not saved', { description: err.response?.data?.message || 'Please try again.' }) }
    finally { if (isCurrent()) setBusy(false) }
  }
  const choose = url => send(() => api.put(`/events/${event.id}/invitation/music`, { soundtrack: url }), 'Soundtrack chosen')
  async function upload(file) {
    if (fileInput.current) fileInput.current.value = ''
    if (!file) return
    if (!AUDIO_FILE.test(file.name) || file.size > AUDIO_LIMIT) { toast.error('Song not added', { description: 'Use an MP3, M4A, OGG or WAV file up to 15 MB.' }); return }
    if (music && !(await confirm({ title: 'Replace the current music?', description: 'Your file takes its place straight away.', confirmLabel: 'Replace music', icon: 'lucide:music' }))) return
    const name = file.name.replace(/\.[^.]+$/, '').slice(0, 80)
    send(async () => api.put(`/events/${event.id}/invitation/music`, { file: await readImage(file), title: name }), 'Song uploaded')
  }
  async function remove() {
    const ok = await confirm({ title: 'Remove the music?', description: music?.source === 'upload' ? 'It is taken off your invitation and your file is deleted from storage.' : 'It is taken off your invitation.', confirmLabel: 'Remove music', tone: 'danger', icon: 'lucide:music-off' })
    if (ok) send(() => api.delete(`/events/${event.id}/invitation/music`), 'Music removed')
  }
  const saveDetails = patch => send(() => api.put(`/events/${event.id}/invitation/music`, patch))
  const currentName = music ? (music.source === 'soundtrack' ? CURATED_SOUNDTRACKS.find(item => item.url === music.url)?.name || 'Soundtrack' : music.title || 'Your song') : ''
  return <section className="builder-section surface event-form music-section" aria-labelledby="b-music"><h3 id="b-music"><span>{number}</span>Music &amp; audio</h3>
    {confirmElement}
    <p className="field-hint">Optional background music. It never plays by itself: guests tap the music button to start or pause it, and everything else works without it.</p>
    {!included && <div className="music-locked"><Icon icon="lucide:lock" aria-hidden="true" /><span>Background music is included with the Plus and Pro plans.{plan ? '' : ' '}{!plan && <Link to={`/events/${event.id}/plan`}>See plans</Link>}</span></div>}
    {music && <div className="music-current">
      <span className="music-current-icon" aria-hidden="true"><Icon icon={music.source === 'upload' ? 'lucide:file-audio' : 'lucide:music-2'} /></span>
      <div className="music-current-text"><strong>{currentName}</strong><small>{music.source === 'upload' ? 'Your uploaded file' : 'Public-domain soundtrack'}{music.loop ? ' · Repeats' : ' · Plays once'}</small></div>
      <button type="button" className="btn" onClick={() => preview(music.url)} aria-pressed={previewing === music.url}><Icon icon={previewing === music.url ? 'lucide:pause' : 'lucide:play'} aria-hidden="true" />{previewing === music.url ? 'Pause' : 'Preview'}</button>
      <button type="button" className="btn is-danger-text" onClick={remove} disabled={busy}><Icon icon="lucide:trash-2" aria-hidden="true" />Remove</button>
    </div>}
    {music && included && <>
      {music.source === 'upload' && <label>Song title (optional)<input maxLength={80} value={title} onChange={e => setTitle(e.target.value)} onBlur={() => { if (title.trim() !== (music.title || '')) saveDetails({ title: title.trim() }) }} placeholder="Shown when guests hover the music button" /></label>}
      <label className="publish-row is-switch"><span><strong>Repeat the music</strong><small>Starts again when it ends, until the guest pauses it.</small></span>
        <input type="checkbox" role="switch" checked={music.loop !== false} disabled={busy} onChange={e => saveDetails({ loop: e.target.checked })} /></label>
    </>}
    <fieldset className="music-tracks" disabled={!included || busy}>
      <legend>Choose a soundtrack</legend>
      {CURATED_SOUNDTRACKS.map(track => <div key={track.url} className={`music-track${music?.url === track.url ? ' is-selected' : ''}`}>
        <button type="button" className="music-track-play" onClick={() => preview(track.url)} aria-label={`${previewing === track.url ? 'Pause' : 'Preview'} ${track.name}`} aria-pressed={previewing === track.url}><Icon icon={previewing === track.url ? 'lucide:pause' : 'lucide:play'} aria-hidden="true" /></button>
        <span><strong>{track.name}</strong><small>{track.mood}</small></span>
        {music?.url === track.url ? <em className="template-badge">In use</em> : <button type="button" className="btn" onClick={() => choose(track.url)}>Use</button>}
      </div>)}
    </fieldset>
    <div className="music-upload">
      <input ref={fileInput} type="file" className="sr-only" accept=".mp3,.m4a,.aac,.ogg,.oga,.opus,.wav,audio/mpeg,audio/mp4,audio/ogg,audio/wav" onChange={e => upload(e.target.files?.[0])} aria-label="Upload your own song" tabIndex={-1} disabled={!included || busy} />
      <button type="button" className="btn" onClick={() => fileInput.current?.click()} disabled={!included || busy}><Icon icon={busy ? 'lucide:loader-circle' : 'lucide:upload'} aria-hidden="true" />{music?.source === 'upload' ? 'Replace with another file' : 'Upload your own song'}</button>
      <small className="event-muted">MP3, M4A, OGG or WAV, up to 15 MB. Only use music you have permission to share.</small>
    </div>
  </section>
}
