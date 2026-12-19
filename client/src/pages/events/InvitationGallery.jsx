import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '@iconify/react'
import EventInvitationCard from './EventInvitationCard'
import { CATEGORIES, INVITATION_TEMPLATES, MOODS, recommendTemplates } from './invitationTemplates'
import { TIER_NAMES } from './originalDesigns'

// Universal designs suit any occasion, so they sit beside Recommended. Every design stays
// open to every event; categories only help people browse.
const [UNIVERSAL, ...OCCASIONS] = CATEGORIES
const SECTIONS = [['recommended', 'Recommended'], UNIVERSAL, ['all', 'All'], ...OCCASIONS]
const countsOf = library => Object.fromEntries(CATEGORIES.map(([key]) => [key, library.filter(template => !template.own && template.category === key).length]))

// Each preview is the real card with this event's own words. The chosen design shows the
// organizer's current settings; the rest show how that design starts.
function Option({ name, template, reason, event, values, onChoose, onConfirm }) {
  const chosen = values.template === template.id
  return <label className="template-option">
    <input type="radio" name={name} value={template.id} checked={chosen} onChange={() => onChoose(template)} onClick={() => chosen && onConfirm?.()} aria-label={`${template.name} template`} />
    <span className="template-thumb" aria-hidden="true"><span className={`thumb-sheet${template.front ? '' : ' is-wide'}`}><EventInvitationCard poster event={event} settings={chosen ? values : { ...values, ...template.preset, template: template.id, artwork: 'refreshed' }} /></span></span>
    <strong>{template.name}{template.tier && template.tier !== 'free' && <em className="template-tier">{TIER_NAMES[template.tier]}</em>}</strong><small>{template.note}</small>{reason && <em className="template-badge">{reason}</em>}
  </label>
}

function GalleryDialog({ event, values, mood, onChoose, onClose, library }) {
  const dialog = useRef(null)
  const [filter, setFilter] = useState('recommended')
  useEffect(() => {
    const element = dialog.current, opener = document.activeElement
    element.showModal()
    return () => { element.close(); opener?.focus?.({ preventScroll: true }) }
  }, [])
  const ranked = useMemo(() => recommendTemplates(event, { mood, hasPhoto: Boolean(values.photo) }).filter(({ template }) => library.includes(template)), [event, mood, values.photo, library])
  const counts = countsOf(library)
  const byCategory = CATEGORIES.some(([key]) => key === filter)
  const shown = filter === 'recommended' ? ranked.filter(({ score }) => score >= 2.5).slice(0, 9)
    : filter === 'all' ? ranked
      : byCategory ? ranked.filter(({ template }) => template.category === filter)
        : ranked.filter(({ template }) => template.moods.includes(filter)).sort((a, b) => a.template.moods.indexOf(filter) - b.template.moods.indexOf(filter))
  // An event with few clues still starts from a varied handful.
  const list = filter === 'recommended' && shown.length < 4 ? ranked.slice(0, 6) : shown
  const current = INVITATION_TEMPLATES.find(template => template.id === values.template)
  return <dialog ref={dialog} className="design-gallery event-onboarding" aria-labelledby="gallery-title" onCancel={cancel => { cancel.preventDefault(); onClose() }}>
    <header><div><h2 id="gallery-title">Invitation designs</h2><p>Every preview uses your event’s own details. Any design works for any event.</p></div>
      <button type="button" className="btn is-primary" onClick={onClose}>{current ? `Use ${current.name}` : 'Done'}</button></header>
    <div className="template-filters" role="group" aria-label="Browse designs">{SECTIONS.filter(([key]) => counts[key] !== 0).map(([key, label]) => <button key={key} type="button" className={`filter-chip${key === 'universal' ? ' is-featured' : ''}`} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}{counts[key] ? <small>{counts[key]}</small> : null}</button>)}</div>
    <div className="template-filters is-moods" role="group" aria-label="Filter by mood"><span>Mood</span>{MOODS.map(([key, label]) => <button key={key} type="button" className="filter-chip" aria-pressed={filter === key} onClick={() => setFilter(filter === key ? 'all' : key)}>{label}</button>)}</div>
    <div className="gallery-grid" role="radiogroup" aria-label="Designs">{list.map(({ template, reason }) => <Option key={template.id} name="gallery-template" template={template} reason={filter === 'recommended' ? reason : ''} event={event} values={values} onChoose={onChoose} onConfirm={onClose} />)}</div>
  </dialog>
}

function MoodPicker({ mood, onMood }) {
  return <div className="mood-picker" role="group" aria-label="Mood (optional)"><span>Mood, if you have one in mind</span>{MOODS.map(([key, label]) => <button key={key} type="button" className="filter-chip" aria-pressed={mood === key} onClick={() => onMood(mood === key ? null : key)}>{label}</button>)}</div>
}

export default function InvitationGallery({ event, values, onChoose, onMood, onArtwork, artworkBusy, hideArtwork = false, library = INVITATION_TEMPLATES, pinLabel = 'In use' }) {
  const [open, setOpen] = useState(false)
  const artwork = useRef(null)
  const ranked = useMemo(() => recommendTemplates(event, { mood: values.mood, hasPhoto: Boolean(values.photo) }).filter(({ template }) => library.includes(template)), [event, values.mood, values.photo, library])
  const designs = library.filter(template => !template.own && !template.original).length, originals = library.filter(template => template.original).length
  // The design in use stays first and the shortlist keeps its order, so nothing jumps while choosing.
  const [pinned] = useState(values.template)
  const pin = INVITATION_TEMPLATES.find(template => template.id === pinned)
  const picks = [...(pin ? [{ template: pin, reason: pinLabel }] : []), ...ranked.filter(({ template }) => template.id !== pinned)].slice(0, 4)
  const elsewhere = !picks.some(({ template }) => template.id === values.template) && INVITATION_TEMPLATES.find(template => template.id === values.template)
  const shown = elsewhere ? [{ template: elsewhere, reason: 'Selected' }, ...picks.slice(0, 3)] : picks
  return <>
    {event.type === 'custom' && <MoodPicker mood={values.mood} onMood={onMood} />}
    <div className="template-picker" role="radiogroup" aria-labelledby="b-template">{shown.map(({ template, reason }) => <Option key={template.id} name="template" template={template} reason={reason} event={event} values={values} onChoose={onChoose} />)}</div>
    <button type="button" className="btn gallery-open" onClick={() => setOpen(true)}><Icon icon="lucide:layout-grid" aria-hidden="true" />See all {designs} designs{originals ? ` and ${originals} originals` : ''}</button>
    {!hideArtwork && <div className="own-artwork"><span aria-hidden="true"><Icon icon="lucide:image-up" /></span>
      <p><strong>Already have a flyer or invitation?</strong><small>Upload it and guests see it whole, with your event details and RSVP underneath.</small></p>
      <label className={`btn event-upload${artworkBusy ? ' is-disabled' : ''}`}>{artworkBusy ? 'Working…' : 'Upload artwork'}<input ref={artwork} type="file" accept="image/jpeg,image/png,image/webp" disabled={artworkBusy} onChange={change => { const file = change.target.files?.[0]; artwork.current.value = ''; onArtwork(file) }} /></label></div>}
    {open && <GalleryDialog event={event} values={values} mood={values.mood} onChoose={onChoose} onClose={() => setOpen(false)} library={library} />}
  </>
}
