import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import { toast } from '../../utils/toast'
import { useEventScope } from './eventScope'
import UnsavedSetupDialog from './UnsavedSetupDialog'
import useEventLeaveGuard from './useEventLeaveGuard'
import useFitToScreen from '../../utils/useFitToScreen'
import EventInvitationCard from './EventInvitationCard'
import { templateOf } from './invitationTemplates'
import InvitationGallery from './InvitationGallery'
import DownloadInvitation from './DownloadInvitation'
import { SaveBar } from './EventUi'
import InvitationScene from './InvitationScene'
import InvitationPreviewDialog from './InvitationPreviewDialog'
import { OPENINGS, openingOf } from './invitationOpenings'
import { REFRESHED_TEMPLATES } from './ClassicArtwork'
import { persona, typeLabel } from './eventCatalog'
import { StyleThumb } from './StyleThumbs'
import { readImage } from './EventContentEditors'
import EventMusicPanel from './EventMusicPanel'
import { useConfirm } from '../../components/ui/alert-dialog'
import useErrorToast from '../../utils/useErrorToast'

// Curated accents per personality; any custom colour is still allowed.
const WEDDING_SWATCHES = [['Champagne gold', '#96702e'], ['Midnight navy', '#1f3a5f'], ['Sage', '#5f7a5a'], ['Dusty rose', '#a0566a'], ['Burgundy', '#7a2633'], ['Ink', '#26303f']]
const OCCASION_SWATCHES = [['Midnight navy', '#1f3a5f'], ['Teal', '#1f7a72'], ['Champagne gold', '#96702e'], ['Plum', '#5b3a6e'], ['Forest', '#2f5d45'], ['Ink', '#26303f']]
const BIRTHDAY_SWATCHES = [['Coral', '#d9603b'], ['Saffron', '#c98a0b'], ['Teal', '#1f7a72'], ['Berry', '#a3346b'], ['Royal blue', '#2f55c0'], ['Champagne gold', '#96702e']]
const FONTS = [['classic', 'Classic serif', 'Aa', 'Timeless and formal'], ['modern', 'Modern sans', 'Aa', 'Clean and direct'], ['editorial', 'Editorial', 'Aa', 'Italic, airy capitals'], ['script', 'Script', 'Aa', 'Handwritten headline']]
const SIGNATURE = ['signature', 'As designed', 'Aa', 'The pairing made for this design']
const LAYOUTS = [['centered', 'Centred', 'lucide:align-center'], ['left', 'Left aligned', 'lucide:align-left'], ['split', 'Split', 'lucide:columns-2']]
const IMAGERY = [['motif', 'Template art', 'lucide:sparkles'], ['botanical', 'Botanical', 'lucide:leaf'], ['geometric', 'Geometric', 'lucide:shapes'], ['confetti', 'Confetti', 'lucide:party-popper'], ['none', 'None', 'lucide:square']]
const TONES = [['light', 'Light paper', 'lucide:sun'], ['dark', 'Midnight', 'lucide:moon']]
const SAMPLE_GUEST = { guestName: 'Guest', allowedGuests: 1 }
const PLACEMENTS = [['banner', 'Top photo', 'lucide:panel-top'], ['portrait', 'Framed portrait', 'lucide:circle-user-round'], ['backdrop', 'Behind the page', 'lucide:image']]
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'], PHOTO_LIMIT = 12 * 1024 * 1024

function Choices({ name, label, options, value, onChange, render, visual = false }) {
  return <div className={`design-choices${visual ? ' is-visual' : ''}`} role="radiogroup" aria-label={label}>{options.map(([key, title, ...rest]) => <label key={key} className="design-choice">
    <input type="radio" name={name} value={key} checked={value === key} onChange={() => onChange(key)} aria-label={title} />
    <span className="design-choice-body">{render ? render(key, title, ...rest) : <><Icon icon={rest[0]} aria-hidden="true" />{title}</>}</span>
  </label>)}</div>
}

// A saved photo whose file can no longer be fetched shows a clear placeholder, not its alt text.
function PhotoThumb({ src }) {
  const [failed, setFailed] = useState(false)
  if (failed) return <span className="photo-field-thumb is-empty is-missing" role="img" aria-label="Photo could not be loaded. Replace it to fix." title="This photo could not be loaded. Replace it to fix."><Icon icon="lucide:image-off" /></span>
  return <img className="photo-field-thumb" src={src} alt="Current invitation photo" referrerPolicy="no-referrer" data-no-fallback onError={() => setFailed(true)} />
}

export default function EventInvitationBuilder({ initial }) {
  // The preview card fits beside the controls without scrolling (header, toolbar and download button kept clear).
  const { ref: fitRef, style: fitStyle } = useFitToScreen({ reserve: 250, min: 0.45 })
  const isCurrent = useEventScope()
  const [event, setEvent] = useState(initial.event)
  const [values, setValues] = useState(initial.settings)
  const [savedValues, setSavedValues] = useState(initial.settings)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useErrorToast(error ? `${error} Your edits are kept. Reload this page to load changes from another tab.` : '', { title: 'Invitation not saved' })
  const [notice, setNotice] = useState('')
  const [device, setDevice] = useState('desktop')
  const [sampleNote, setSampleNote] = useState(false)
  const [preview, setPreview] = useState(null)
  const sampleGuest = sampleNote ? { ...SAMPLE_GUEST, greeting: 'Dear Amaka,', customMessage: 'It would mean so much to have you there.' } : SAMPLE_GUEST
  const pending = useRef(null)
  const photoInput = useRef(null)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [confirm, confirmElement] = useConfirm()
  const dirty = JSON.stringify(values) !== JSON.stringify(savedValues)
  const blocker = useEventLeaveGuard(dirty, busy, isCurrent)
  function save() {
    if (pending.current) return pending.current
    setBusy(true); setError(''); setNotice('')
    pending.current = (async () => {
      try {
        const { registration, photo: _photo, music: _music, ...rest } = values
        const response = await api.put(`/events/${event.id}/invitation`, { ...rest, registration: { enabled: Boolean(registration?.enabled), maxPeople: registration?.maxPeople ?? null, partyMax: registration?.partyMax ?? 1 }, revision: event.revision })
        if (!isCurrent()) return false
        if (response.data.event.id !== event.id) throw new Error('Unexpected event response')
        setEvent(response.data.event); setValues(response.data.settings); setSavedValues(response.data.settings); setNotice('Invitation changes saved.')
        toast.success('Invitation saved', { description: 'Your design is saved. You can keep editing any time.' })
        return true
      } catch (err) {
        if (isCurrent()) { const message = err.response?.data?.message || 'Save interrupted. Your edits are still here.'; setError(message); toast.error('Invitation not saved', { description: message }) }
        return false
      } finally { pending.current = null; if (isCurrent()) setBusy(false) }
    })()
    return pending.current
  }
  const change = patch => { setValues(current => ({ ...current, ...patch })); setNotice('') }
  // The photo saves on its own route straight away; unsaved design edits stay as they are.
  function applyPhoto(response) {
    if (response.data.event.id !== event.id) throw new Error('Unexpected event response')
    const photo = response.data.settings.photo
    setEvent(response.data.event); setValues(current => ({ ...current, photo })); setSavedValues(current => ({ ...current, photo }))
  }
  // Music, like the photo, saves on its own route straight away.
  function applyMusic(response) {
    const music = response.data.settings.music
    setEvent(response.data.event); setValues(current => ({ ...current, music })); setSavedValues(current => ({ ...current, music }))
  }
  // A finished flyer replaces the photo, so an existing picture is only dropped on purpose.
  async function uploadArtwork(file) {
    if (!file) return
    if (savedValues.photo && !(await confirm({ title: 'Replace your current picture?', description: 'This invitation keeps one picture. The new artwork takes its place straight away.', confirmLabel: 'Replace picture', icon: 'lucide:image-up' }))) return
    if (await uploadPhoto(file) && isCurrent()) { const own = templateOf('artwork'); change({ template: own.id, ...own.preset, accent: values.accent }) }
  }
  async function uploadPhoto(file) {
    if (photoInput.current) photoInput.current.value = ''
    if (!file) return
    if (!PHOTO_TYPES.includes(file.type) || file.size > PHOTO_LIMIT) { toast.error('Photo not added', { description: 'Use a JPEG, PNG or WebP image up to 12 MB.' }); return }
    const replacing = Boolean(savedValues.photo)
    setPhotoBusy(true)
    try {
      const response = await api.put(`/events/${event.id}/invitation/photo`, { image: await readImage(file) })
      if (!isCurrent()) return
      applyPhoto(response)
      toast.success(replacing ? 'Photo replaced' : 'Photo added', { description: 'It is saved on your invitation. Guests see it once the invitation is published.' })
      return true
    } catch (err) { if (isCurrent()) toast.error('Photo not saved', { description: err.response?.data?.message || 'Please try again.' }) }
    finally { if (isCurrent()) setPhotoBusy(false) }
  }
  // Publishing makes every guest link live, so it asks first; so does switching links off.
  async function togglePublished(next) {
    const ok = await confirm(next
      ? { title: 'Publish guest links?', description: 'After you save, every guest with a personal link can open this invitation and RSVP. If registration is on, its link goes live too. You can unpublish at any time.', confirmLabel: 'Publish when I save', icon: 'lucide:send' }
      : { title: 'Turn off guest links?', description: 'After you save, guests can no longer open their invitation or RSVP until you publish again. Replies already received are kept.', confirmLabel: 'Turn off when I save', tone: 'danger', icon: 'lucide:eye-off' })
    if (ok) change({ published: next })
  }

  async function removePhoto() {
    const ok = await confirm({ title: 'Remove the invitation photo?', description: 'It is taken off your invitation and deleted from storage. Your other design choices stay as they are.', confirmLabel: 'Remove photo', tone: 'danger', icon: 'lucide:image-off' })
    if (!ok || !isCurrent()) return
    setPhotoBusy(true)
    try { applyPhoto(await api.delete(`/events/${event.id}/invitation/photo`)); if (isCurrent()) toast.success('Photo removed') }
    catch (err) { if (isCurrent()) toast.error('Photo not removed', { description: err.response?.data?.message || 'Please try again.' }) }
    finally { if (isCurrent()) setPhotoBusy(false) }
  }
  const changeRegistration = patch => change({ registration: { ...values.registration, ...patch } })
  // Picking a different design means the look shown in the gallery, so it uses the refreshed artwork.
  const chooseTemplate = template => change({ template: template.id, ...template.preset, ...(template.id !== values.template ? { artwork: 'refreshed' } : {}) })
  const canPublish = initial.publicationEnabled && (initial.plan || savedValues.published)
  const swatches = templateOf(values.template).front?.palettes.length ? templateOf(values.template).front.palettes : persona(event.type) === 'wedding' ? WEDDING_SWATCHES : persona(event.type) === 'birthday' ? BIRTHDAY_SWATCHES : OCCASION_SWATCHES
  // Designs with their own composition bring their palette, lettering and photo frame.
  const front = templateOf(values.template).front
  const ownArtwork = values.template === 'artwork'
  const tones = front ? TONES.filter(([key]) => front.tones.includes(key)) : TONES
  const registrationLink = savedValues.registration?.slug ? `${window.location.origin}/event-register/${savedValues.registration.slug}` : ''
  const registrationLive = savedValues.registration?.enabled && savedValues.published && initial.publicationEnabled
  async function copyRegistration() {
    try { await navigator.clipboard.writeText(registrationLink); toast.success('Registration link copied') } catch { toast.error('Could not copy the link', { description: registrationLink }) }
  }
  return <>
    <div className="builder">
      <form className="builder-controls" id="invitation-builder" onSubmit={submit => { submit.preventDefault(); save() }}>
        <fieldset className="event-form-fields" disabled={busy}>
          <section className="builder-section surface event-form" aria-labelledby="b-template"><h3 id="b-template"><span>1</span>Template</h3>
            <p className="field-hint">Suggested for {event.shared.title || typeLabel(event)}. Changing the design keeps your details, guests, replies and photo.</p>
            <InvitationGallery event={event} values={values} onChoose={chooseTemplate} onMood={mood => change({ mood })} onArtwork={uploadArtwork} artworkBusy={photoBusy} />
            {REFRESHED_TEMPLATES.includes(values.template) && savedValues.artwork === 'classic' && <label className="publish-row is-switch"><span><strong>Use the refreshed artwork</strong><small>This invitation was published with the original {templateOf(values.template).name} artwork, and guests keep seeing it until you switch this on and save.</small></span>
              <input type="checkbox" role="switch" checked={values.artwork !== 'classic'} onChange={e => change({ artwork: e.target.checked ? 'refreshed' : 'classic' })} /></label>}
          </section>
          <section className="builder-section surface event-form style-section" aria-labelledby="b-style" style={{ '--thumb-accent': values.accent }}><h3 id="b-style"><span>2</span>Style</h3>
            {front?.fixedColours && <p className="field-hint">This original design keeps its own artwork and text colours. The accent colours its dividing lines; the first swatch is its own colour.</p>}<div className="design-group"><p className="design-label" id="b-colour">{front?.fixedColours ? 'Line colour' : 'Accent colour'}</p>
              <div className="swatches" role="radiogroup" aria-labelledby="b-colour">{swatches.map(([name, hex]) => <label key={hex} className="swatch" title={name} style={{ '--swatch': hex }}>
                <input type="radio" name="accent" value={hex} checked={values.accent.toLowerCase() === hex} onChange={() => change({ accent: hex })} aria-label={name} /><span />
              </label>)}
                <label className="swatch-custom"><input type="color" value={values.accent} onChange={e => change({ accent: e.target.value })} aria-label="Custom accent colour" />Custom</label></div></div>
            <div className="design-group"><p className="design-label">Typography</p>
              <Choices name="font" label="Typography" options={front ? [SIGNATURE, ...FONTS] : FONTS} value={values.font} onChange={font => change({ font })} render={(key, title, sample, note) => <><span className={`font-sample font-${key}${key === 'signature' ? ` is-${values.template}` : ''}`} aria-hidden="true">{sample}</span><span><strong>{title}</strong><small>{note}</small></span></>} /></div>
            {!front && <div className="design-group"><p className="design-label">Layout</p><Choices visual name="layout" label="Layout" options={LAYOUTS} value={values.layout} onChange={layout => change({ layout })} render={(key, title) => <><StyleThumb kind="layout" value={key} tone={values.tone} /><span className="style-choice-label">{title}</span></>} /></div>}
            {!front && <div className="design-group"><p className="design-label">Imagery</p><Choices visual name="imagery" label="Imagery" options={IMAGERY} value={values.imagery} onChange={imagery => change({ imagery })} render={(key, title) => <><StyleThumb kind="imagery" value={key} tone={values.tone} /><span className="style-choice-label">{title}</span></>} /></div>}
            <div className="design-group"><p className="design-label" id="b-photo">{ownArtwork ? 'Your artwork' : 'Your photo'}</p>
              <div className="photo-field" aria-labelledby="b-photo" aria-busy={photoBusy}>
                {savedValues.photo?.url ? <PhotoThumb key={savedValues.photo.url} src={savedValues.photo.url} /> : <span className="photo-field-thumb is-empty" aria-hidden="true"><Icon icon="lucide:image" /></span>}
                <div className="photo-field-actions">
                  <label className={`btn event-upload${photoBusy ? ' is-disabled' : ''}`}><Icon icon="lucide:image-up" aria-hidden="true" />{photoBusy ? 'Working…' : savedValues.photo ? `Replace ${ownArtwork ? 'artwork' : 'photo'}` : `Upload ${ownArtwork ? 'artwork' : 'photo'}`}<input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" disabled={photoBusy} onChange={e => uploadPhoto(e.target.files?.[0])} /></label>
                  {savedValues.photo && <button type="button" className="text-button is-danger" disabled={photoBusy} onClick={removePhoto}>Remove</button>}
                  <small className="field-meta">JPEG, PNG or WebP, up to 12 MB. Optimized and saved straight away.{front && ` ${front.photo}.`}</small>
                </div>
              </div>
              {savedValues.photo && !ownArtwork && <><p className="design-sublabel">Placement</p><Choices visual name="photoPlacement" label="Photo placement" options={front ? PLACEMENTS.filter(([key]) => key === 'backdrop').concat([['banner', 'As designed', 'lucide:layout-template']]) : PLACEMENTS} value={values.photoPlacement || 'banner'} onChange={photoPlacement => change({ photoPlacement })} render={(key, title) => <><StyleThumb kind="placement" value={key} tone={values.tone} /><span className="style-choice-label">{title}</span></>} /></>}
            </div>
            {tones.length > 1 && <div className="design-group"><p className="design-label">Card tone</p><Choices visual name="tone" label="Card tone" options={tones} value={values.tone} onChange={tone => change({ tone })} render={(key, title) => <><StyleThumb kind="tone" value={key} tone={values.tone} /><span className="style-choice-label">{title}</span></>} /></div>}
          </section>
          <section className="builder-section surface event-form" aria-labelledby="b-opening"><h3 id="b-opening"><span>3</span>Opening</h3>
            <p className="field-hint">What guests see first. It plays once per visit, and they can skip it at any time.</p>
            <div className="opening-picker" role="radiogroup" aria-labelledby="b-opening">{OPENINGS.map(item => <label key={item.id} className="opening-option">
              <input type="radio" name="opening" value={item.id} checked={openingOf(values) === item.id} onChange={() => change({ opening: item.id })} aria-label={item.name} />
              <span className="opening-option-icon" aria-hidden="true"><Icon icon={item.icon} /></span>
              <span><strong>{item.name}{initial.suggestedOpening === item.id && <em className="template-badge">Suggested</em>}</strong><small>{item.note}</small></span>
            </label>)}</div>
            {openingOf(values) !== 'direct' && <button type="button" className="btn opening-play" onClick={() => setPreview({ play: true })}><Icon icon="lucide:play" aria-hidden="true" />Preview opening</button>}
          </section>
          <section className="builder-section surface event-form" aria-labelledby="b-words"><h3 id="b-words"><span>4</span>Words &amp; timing</h3>
            <p className="field-hint">The title, {event.type === 'wedding' ? 'couple' : 'hosts'}, date, venue and description come from <Link to={`/events/${event.id}/setup`}>event details</Link>.</p>
            <div><label>Invitation message<textarea required maxLength={2000} rows={5} value={values.message} onChange={e => change({ message: e.target.value })} aria-describedby="message-meta" /></label><p id="message-meta" className="field-meta"><span>Shown to every guest. Add personal notes per guest on the guest list.</span><span>{values.message.length} / 2000</span></p></div>
            {event.shared.description && <label className="publish-row"><input type="checkbox" checked={values.showDescription !== false} onChange={e => change({ showDescription: e.target.checked })} /><span><strong>Show the event description</strong><small>Appears under the title on the card.</small></span></label>}
            <label>RSVP deadline (optional, UTC)<input type="datetime-local" value={values.rsvpDeadline ? values.rsvpDeadline.slice(0, 16) : ''} onChange={e => change({ rsvpDeadline: e.target.value ? `${e.target.value}:00.000Z` : null })} /></label>
          </section>
          <EventMusicPanel number={5} event={event} music={savedValues.music} plan={initial.plan} isCurrent={isCurrent} onSaved={applyMusic} />
          <section className="builder-section surface event-form" aria-labelledby="b-links"><h3 id="b-links"><span>6</span>Guest links</h3>
            <p className="field-hint">Every guest on your list gets a private, personal link with their own greeting and allowance. <Link to={`/events/${event.id}/guests`}>Manage guests and links</Link>.</p>
            <label className="publish-row is-switch"><span><strong>Also allow open registration</strong><small>Anyone with the registration link can sign up once with their email. Registrations count towards your plan's guest limit.</small></span>
              <input type="checkbox" role="switch" checked={Boolean(values.registration?.enabled)} onChange={e => changeRegistration({ enabled: e.target.checked })} /></label>
            {values.registration?.enabled && <div className="event-field-grid is-paired">
              <label>Registration capacity (people)<input type="number" inputMode="numeric" min="1" max="500" placeholder="Up to your plan limit" value={values.registration.maxPeople ?? ''} onChange={e => changeRegistration({ maxPeople: e.target.value ? Number(e.target.value) : null })} /></label>
              <label>People per registration<input type="number" inputMode="numeric" min="1" max="10" required value={values.registration.partyMax ?? 1} onChange={e => changeRegistration({ partyMax: Number(e.target.value) || 1 })} /></label>
            </div>}
            {savedValues.registration?.enabled && (registrationLive
              ? <div className="link-field"><input readOnly value={registrationLink} aria-label="Registration link" onFocus={e => e.target.select()} /><button type="button" className="btn" onClick={copyRegistration}><Icon icon="lucide:copy" aria-hidden="true" />Copy</button></div>
              : <p className="event-muted">The registration link goes live when this invitation is published.</p>)}
          </section>
          <section className="builder-section surface event-form" aria-labelledby="b-publish"><h3 id="b-publish"><span>7</span>Publish</h3>
            <label className={`publish-row is-switch${values.published ? ' is-on' : ''}`}><span><strong>Publish guest invitation links</strong><small>{!initial.publicationEnabled ? 'Publishing is switched off on this server while new events are prepared for launch.' : !initial.plan && !savedValues.published ? 'Choose a plan for this event before publishing.' : 'Applies when you save. Unpublishing turns off guest links and RSVP.'}</small></span>
              <input type="checkbox" role="switch" checked={values.published} disabled={!canPublish} onChange={e => togglePublished(e.target.checked)} /></label>
            {initial.publicationEnabled && !initial.plan && !savedValues.published && <Link className="btn" to={`/events/${event.id}/plan`}><Icon icon="lucide:sparkles" aria-hidden="true" />Compare plans</Link>}
            <label className="publish-row is-switch"><span><strong>Show “Made with VowLink” at the foot of the page</strong><small>{initial.plan || savedValues.footer === 'hidden' ? 'A small, quiet line under the invitation. Your plan lets you hide it.' : 'A small, quiet line under the invitation. Any paid plan lets you hide it.'}</small></span>
              <input type="checkbox" role="switch" checked={values.footer !== 'hidden'} disabled={!initial.plan && savedValues.footer !== 'hidden'} onChange={e => change({ footer: e.target.checked ? 'shown' : 'hidden' })} /></label>
            <div className="guest-theme-choice"><p className="design-sublabel">Guests' starting theme</p>
              <p className="field-hint">The light or dark look guests see first. Your design's colours and artwork stay the same, and guests can still switch; their own choice is remembered on their device.</p>
              <Choices name="guestTheme" label="Guests' starting theme" value={values.guestTheme || 'auto'} onChange={key => change({ guestTheme: key === 'auto' ? null : key })}
                options={[['auto', "Guest's own setting", 'lucide:user'], ['dark', 'Dark', 'lucide:moon'], ['light', 'Light', 'lucide:sun'], ['system', 'Match their device', 'lucide:monitor']]} /></div>
          </section>
        </fieldset>
      </form>
      <section className="builder-stage" aria-label="Invitation preview">
        <div className="stage-toolbar"><p className="eyebrow">Live preview</p>
          <div className="stage-tools">
            <button type="button" className="btn stage-full" onClick={() => setPreview({ play: false })}><Icon icon="lucide:maximize-2" aria-hidden="true" />View as guest</button>
            <label className="stage-note-toggle"><input type="checkbox" checked={sampleNote} onChange={e => setSampleNote(e.target.checked)} />Sample personal note</label>
            <div className="segmented" role="group" aria-label="Preview size">{[['desktop', 'Desktop'], ['mobile', 'Phone']].map(([key, label]) => <button key={key} type="button" aria-pressed={device === key} onClick={() => setDevice(key)}><Icon icon={key === 'desktop' ? 'lucide:monitor' : 'lucide:smartphone'} aria-hidden="true" /> {label}</button>)}</div>
          </div></div>
        <div className="stage" style={{ '--invitation-accent': values.accent }}><InvitationScene event={event} template={values.template} photo={values.photoPlacement === 'backdrop' ? savedValues.photo?.url : ''} /><div className={`stage-frame is-${device}`} ref={fitRef} style={fitStyle}><div className="device"><EventInvitationCard event={event} settings={values} guest={sampleGuest} /></div></div></div>
        <DownloadInvitation event={event} settings={values} />
      </section>
    </div>
    <SaveBar form="invitation-builder" region="Save invitation" busy={busy} dirty={dirty} notice={notice} />
    <UnsavedSetupDialog blocker={blocker} busy={busy} dirty={dirty} error={error} save={save} isCurrent={isCurrent} completed />
    {preview && <InvitationPreviewDialog event={event} settings={values} guest={sampleGuest} playOpening={preview.play} onClose={() => setPreview(null)} />}
    {confirmElement}
  </>
}
