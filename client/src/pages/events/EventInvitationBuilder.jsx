import { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import { toast } from '../../utils/toast'
import { useEventScope } from './eventScope'
import UnsavedSetupDialog from './UnsavedSetupDialog'
import useEventLeaveGuard from './useEventLeaveGuard'
import EventInvitationCard, { INVITATION_TEMPLATES, templateFits } from './EventInvitationCard'
import { SaveBar } from './EventUi'
import EventArt from './EventArt'
import { persona, typeLabel } from './eventCatalog'

// Curated accents per personality; any custom colour is still allowed.
const WEDDING_SWATCHES = [['Champagne gold', '#96702e'], ['Midnight navy', '#1f3a5f'], ['Sage', '#5f7a5a'], ['Dusty rose', '#a0566a'], ['Burgundy', '#7a2633'], ['Ink', '#26303f']]
const OCCASION_SWATCHES = [['Midnight navy', '#1f3a5f'], ['Teal', '#1f7a72'], ['Champagne gold', '#96702e'], ['Plum', '#5b3a6e'], ['Forest', '#2f5d45'], ['Ink', '#26303f']]
const BIRTHDAY_SWATCHES = [['Coral', '#d9603b'], ['Saffron', '#c98a0b'], ['Teal', '#1f7a72'], ['Berry', '#a3346b'], ['Royal blue', '#2f55c0'], ['Champagne gold', '#96702e']]
const FILTERS = [['suggested', 'Suggested'], ['all', 'All'], ['wedding', 'Weddings'], ['birthday', 'Birthdays'], ['graduation', 'Graduations'], ['conference', 'Conferences'], ['religious', 'Religious'], ['party', 'Parties']]
const FILTER_TYPES = { conference: ['conference', 'seminar', 'corporate'], party: ['party', 'social'], wedding: ['wedding', 'anniversary'] }
const FONTS = [['classic', 'Classic serif', 'Aa', 'Timeless and formal'], ['modern', 'Modern sans', 'Aa', 'Clean and direct'], ['editorial', 'Editorial', 'Aa', 'Italic, airy capitals'], ['script', 'Script', 'Aa', 'Handwritten headline']]
const LAYOUTS = [['centered', 'Centred', 'lucide:align-center'], ['left', 'Left aligned', 'lucide:align-left'], ['split', 'Split', 'lucide:columns-2']]
const IMAGERY = [['motif', 'Template art', 'lucide:sparkles'], ['botanical', 'Botanical', 'lucide:leaf'], ['geometric', 'Geometric', 'lucide:shapes'], ['confetti', 'Confetti', 'lucide:party-popper'], ['none', 'None', 'lucide:square']]
const TONES = [['light', 'Light paper', 'lucide:sun'], ['dark', 'Midnight', 'lucide:moon']]
const SAMPLE_GUEST = { guestName: 'Guest', allowedGuests: 1 }

function Choices({ name, label, options, value, onChange, render }) {
  return <div className="design-choices" role="radiogroup" aria-label={label}>{options.map(([key, title, ...rest]) => <label key={key} className="design-choice">
    <input type="radio" name={name} value={key} checked={value === key} onChange={() => onChange(key)} aria-label={title} />
    <span className="design-choice-body">{render ? render(key, title, ...rest) : <><Icon icon={rest[0]} aria-hidden="true" />{title}</>}</span>
  </label>)}</div>
}

export default function EventInvitationBuilder({ initial }) {
  const isCurrent = useEventScope()
  const [event, setEvent] = useState(initial.event)
  const [values, setValues] = useState(initial.settings)
  const [savedValues, setSavedValues] = useState(initial.settings)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [device, setDevice] = useState('desktop')
  const [filter, setFilter] = useState(initial.event.type === 'custom' ? 'all' : 'suggested')
  const [sampleNote, setSampleNote] = useState(false)
  const pending = useRef(null)
  const dirty = JSON.stringify(values) !== JSON.stringify(savedValues)
  const blocker = useEventLeaveGuard(dirty, busy, isCurrent)
  function save() {
    if (pending.current) return pending.current
    setBusy(true); setError(''); setNotice('')
    pending.current = (async () => {
      try {
        const { registration, ...rest } = values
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
  const changeRegistration = patch => change({ registration: { ...values.registration, ...patch } })
  const chooseTemplate = template => change({ template: template.id, ...template.preset })
  const canPublish = initial.publicationEnabled && (initial.plan || savedValues.published)
  const swatches = persona(event.type) === 'wedding' ? WEDDING_SWATCHES : persona(event.type) === 'birthday' ? BIRTHDAY_SWATCHES : OCCASION_SWATCHES
  const templates = useMemo(() => INVITATION_TEMPLATES.filter(template => filter === 'all' ? true
    : filter === 'suggested' ? templateFits(template, event.type) : (FILTER_TYPES[filter] || [filter]).some(type => template.fits.includes(type) || template.fits.includes('all'))), [filter, event.type])
  const registrationLink = savedValues.registration?.slug ? `${window.location.origin}/event-register/${savedValues.registration.slug}` : ''
  const registrationLive = savedValues.registration?.enabled && savedValues.published && initial.publicationEnabled
  async function copyRegistration() {
    try { await navigator.clipboard.writeText(registrationLink); toast.success('Registration link copied') } catch { toast.error('Could not copy the link', { description: registrationLink }) }
  }
  return <>
    {error && <p role="alert" className="event-error">{error} Your edits have been retained. Reload this page to load changes from another tab.</p>}
    <div className="builder">
      <form className="builder-controls" id="invitation-builder" onSubmit={submit => { submit.preventDefault(); save() }}>
        <fieldset className="event-form-fields" disabled={busy}>
          <section className="builder-section surface event-form" aria-labelledby="b-template"><h3 id="b-template"><span>1</span>Template</h3>
            <p className="field-hint">Start from a design made for {typeLabel(event).toLowerCase()} events, or start blank. Everything stays editable.</p>
            <div className="template-filters" role="group" aria-label="Template collections">{FILTERS.map(([key, label]) => <button key={key} type="button" className="filter-chip" aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}</div>
            <div className="template-picker" role="radiogroup" aria-labelledby="b-template">{templates.map(template => <label key={template.id} className="template-option">
              <input type="radio" name="template" value={template.id} checked={values.template === template.id} onChange={() => chooseTemplate(template)} aria-label={`${template.name} template`} />
              <span className="template-thumb" aria-hidden="true"><EventInvitationCard event={event} settings={{ ...values, template: template.id, ...template.preset }} guest={{ guestName: 'Guest', allowedGuests: 1 }} /></span>
              <strong>{template.name}{templateFits(template, event.type) && !template.fits.includes('all') && <em className="template-badge">Suggested</em>}</strong><small>{template.note}</small>
            </label>)}</div>
          </section>
          <section className="builder-section surface event-form" aria-labelledby="b-style"><h3 id="b-style"><span>2</span>Style</h3>
            <div className="design-group"><p className="design-label" id="b-colour">Accent colour</p>
              <div className="swatches" role="radiogroup" aria-labelledby="b-colour">{swatches.map(([name, hex]) => <label key={hex} className="swatch" title={name} style={{ '--swatch': hex }}>
                <input type="radio" name="accent" value={hex} checked={values.accent.toLowerCase() === hex} onChange={() => change({ accent: hex })} aria-label={name} /><span />
              </label>)}
                <label className="swatch-custom"><input type="color" value={values.accent} onChange={e => change({ accent: e.target.value })} aria-label="Custom accent colour" />Custom</label></div></div>
            <div className="design-group"><p className="design-label">Typography</p>
              <Choices name="font" label="Typography" options={FONTS} value={values.font} onChange={font => change({ font })} render={(key, title, sample, note) => <><span className={`font-sample font-${key}`} aria-hidden="true">{sample}</span><span><strong>{title}</strong><small>{note}</small></span></>} /></div>
            <div className="design-group"><p className="design-label">Layout</p><Choices name="layout" label="Layout" options={LAYOUTS} value={values.layout} onChange={layout => change({ layout })} /></div>
            <div className="design-group"><p className="design-label">Imagery</p><Choices name="imagery" label="Imagery" options={IMAGERY} value={values.imagery} onChange={imagery => change({ imagery })} /></div>
            <div className="design-group"><p className="design-label">Card tone</p><Choices name="tone" label="Card tone" options={TONES} value={values.tone} onChange={tone => change({ tone })} /></div>
          </section>
          <section className="builder-section surface event-form" aria-labelledby="b-words"><h3 id="b-words"><span>3</span>Words &amp; timing</h3>
            <p className="field-hint">The title, {event.type === 'wedding' ? 'couple' : 'hosts'}, date, venue and description come from <Link to={`/events/${event.id}/setup`}>event details</Link>.</p>
            <div><label>Invitation message<textarea required maxLength={2000} rows={5} value={values.message} onChange={e => change({ message: e.target.value })} aria-describedby="message-meta" /></label><p id="message-meta" className="field-meta"><span>Shown to every guest. Add personal notes per guest on the guest list.</span><span>{values.message.length} / 2000</span></p></div>
            {event.shared.description && <label className="publish-row"><input type="checkbox" checked={values.showDescription !== false} onChange={e => change({ showDescription: e.target.checked })} /><span><strong>Show the event description</strong><small>Appears under the title on the card.</small></span></label>}
            <label>RSVP deadline (optional, UTC)<input type="datetime-local" value={values.rsvpDeadline ? values.rsvpDeadline.slice(0, 16) : ''} onChange={e => change({ rsvpDeadline: e.target.value ? `${e.target.value}:00.000Z` : null })} /></label>
          </section>
          <section className="builder-section surface event-form" aria-labelledby="b-links"><h3 id="b-links"><span>4</span>Guest links</h3>
            <p className="field-hint">Every guest on your list gets a private, personal link with their own greeting and allowance. <Link to={`/events/${event.id}/guests`}>Manage guests and links</Link>.</p>
            <label className="publish-row"><input type="checkbox" checked={Boolean(values.registration?.enabled)} onChange={e => changeRegistration({ enabled: e.target.checked })} />
              <span><strong>Also allow open registration</strong><small>Anyone with the registration link can sign up once with their email. Registrations count towards your plan's guest limit.</small></span></label>
            {values.registration?.enabled && <div className="event-field-grid is-paired">
              <label>Registration capacity (people)<input type="number" inputMode="numeric" min="1" max="500" placeholder="Up to your plan limit" value={values.registration.maxPeople ?? ''} onChange={e => changeRegistration({ maxPeople: e.target.value ? Number(e.target.value) : null })} /></label>
              <label>People per registration<input type="number" inputMode="numeric" min="1" max="10" required value={values.registration.partyMax ?? 1} onChange={e => changeRegistration({ partyMax: Number(e.target.value) || 1 })} /></label>
            </div>}
            {savedValues.registration?.enabled && (registrationLive
              ? <div className="link-field"><input readOnly value={registrationLink} aria-label="Registration link" onFocus={e => e.target.select()} /><button type="button" className="btn" onClick={copyRegistration}><Icon icon="lucide:copy" aria-hidden="true" />Copy</button></div>
              : <p className="event-muted">The registration link goes live when this invitation is published.</p>)}
          </section>
          <section className="builder-section surface event-form" aria-labelledby="b-publish"><h3 id="b-publish"><span>5</span>Publish</h3>
            <label className="publish-row"><input type="checkbox" checked={values.published} disabled={!canPublish} onChange={e => change({ published: e.target.checked })} />
              <span><strong>Publish guest invitation links</strong><small>{!initial.publicationEnabled ? 'Publishing is switched off on this server while new events are prepared for launch.' : !initial.plan && !savedValues.published ? 'Choose a plan for this event before publishing.' : 'Applies when you save. Unpublishing turns off guest links and RSVP.'}</small></span></label>
            {initial.publicationEnabled && !initial.plan && !savedValues.published && <Link className="btn" to={`/events/${event.id}/plan`}><Icon icon="lucide:sparkles" aria-hidden="true" />Compare plans</Link>}
          </section>
        </fieldset>
      </form>
      <section className="builder-stage" aria-label="Invitation preview">
        <div className="stage-toolbar"><p className="eyebrow">Live preview</p>
          <div className="stage-tools">
            <label className="stage-note-toggle"><input type="checkbox" checked={sampleNote} onChange={e => setSampleNote(e.target.checked)} />Sample personal note</label>
            <div className="segmented" role="group" aria-label="Preview size">{[['desktop', 'Desktop'], ['mobile', 'Phone']].map(([key, label]) => <button key={key} type="button" aria-pressed={device === key} onClick={() => setDevice(key)}><Icon icon={key === 'desktop' ? 'lucide:monitor' : 'lucide:smartphone'} aria-hidden="true" /> {label}</button>)}</div>
          </div></div>
        <div className="stage"><EventArt event={event} /><div className={`stage-frame is-${device}`}><div className="device"><EventInvitationCard event={event} settings={values} guest={sampleNote ? { ...SAMPLE_GUEST, greeting: 'Dear Amaka,', customMessage: 'It would mean so much to have you there.' } : SAMPLE_GUEST} /></div></div></div>
      </section>
    </div>
    <SaveBar form="invitation-builder" region="Save invitation" busy={busy} dirty={dirty} notice={notice} />
    <UnsavedSetupDialog blocker={blocker} busy={busy} dirty={dirty} error={error} save={save} isCurrent={isCurrent} completed />
  </>
}
