import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import { toast } from '../../utils/toast'
import useErrorToast from '../../utils/useErrorToast'
import { useConfirm } from '../../components/ui/alert-dialog'
import AuthenticatedEventBoundary from '../events/AuthenticatedEventBoundary'
import EventShell from '../events/EventShell'
import { useEventScope } from '../events/eventScope'
import { LoadFailed, SaveBar } from '../events/EventUi'
import useEventLeaveGuard from '../events/useEventLeaveGuard'
import UnsavedSetupDialog from '../events/UnsavedSetupDialog'
import { DrawerCloseContext } from '../events/EventNavigation'
import { LISTING, STATUS, apiError, naira, readImage, shortDate, whatsappLink } from './vendorFormat'
import '../events/eventStudio.css'
import './vendors.css'

// Vendor workspace (Milestone 4): the same VowLink account, a second workspace.
const VIEWS = [
  ['overview', '', 'lucide:layout-dashboard', 'Overview'],
  ['profile', '/profile', 'lucide:id-card', 'Business profile'],
  ['portfolio', '/portfolio', 'lucide:images', 'Portfolio'],
  ['listing', '/listing', 'lucide:badge-check', 'Listing and billing'],
  ['inquiries', '/inquiries', 'lucide:inbox', 'Inquiries'],
]

export default function VendorWorkspacePage() {
  return <AuthenticatedEventBoundary workspaceId="vendor"><VendorWorkspace /></AuthenticatedEventBoundary>
}

function VendorNav({ view, unread }) {
  const onNavigate = useContext(DrawerCloseContext) || undefined
  return <section className="nav-group" aria-label="Vendor workspace">
    <h2>Your business</h2>
    <ul>{VIEWS.map(([key, suffix, icon, label]) => <li key={key}><Link to={`/vendor${suffix}`} aria-current={view === key ? 'page' : undefined} onClick={onNavigate}>
      <Icon icon={icon} aria-hidden="true" className="nav-icon" /><span className="nav-text"><span>{label}</span></span>
      {key === 'inquiries' && unread > 0 && <span className="nav-count" aria-label={`${unread} new`}>{unread}</span>}
    </Link></li>)}</ul>
  </section>
}

function VendorWorkspace() {
  const isCurrent = useEventScope()
  const { tab } = useParams()
  const view = VIEWS.some(([key]) => key === tab) ? tab : 'overview'
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  useErrorToast(data ? '' : error, { title: 'Could not load your vendor workspace' })
  useEffect(() => {
    let active = true
    api.get('/vendors/me').then(response => { if (active && isCurrent()) { setData(response.data); setError('') } })
      .catch(err => { if (active && isCurrent()) setError(apiError(err, 'Could not load your vendor workspace.')) })
    return () => { active = false }
  }, [refresh, isCurrent])
  const reload = useCallback(() => setRefresh(value => value + 1), [])
  const setProfile = useCallback(profile => setData(current => ({ ...current, activated: true, profile })), [])
  const setUnread = useCallback(unread => setData(current => current.unreadInquiries === unread ? current : { ...current, unreadInquiries: unread }), [])
  const profile = data?.profile
  const nav = data?.activated ? <VendorNav view={view} unread={data.unreadInquiries} /> : null
  return <EventShell bare workspace="vendor" className="vendor-workspace" title="Vendor workspace"
    sidebar={nav ? <nav className="studio-nav surface" aria-label="Vendor navigation">{nav}</nav> : null} drawerNav={nav}>
    {!data && !error && <div className="event-panel event-skeleton" role="status" aria-label="Loading vendor workspace"><span /><span /><span /></div>}
    {!data && error && <LoadFailed title="Your vendor workspace did not load" retry={reload} />}
    {data && !data.activated && <Activate data={data} onActivated={next => setData(next)} />}
    {profile && <>
      <VendorMasthead profile={profile} view={view} />
      {view === 'overview' && <Overview data={data} profile={profile} setProfile={setProfile} />}
      {view === 'profile' && <ProfileEditor key={profile.id} profile={profile} catalog={data.catalog} setProfile={setProfile} />}
      {view === 'portfolio' && <Portfolio profile={profile} limits={data.catalog.limits} setProfile={setProfile} />}
      {view === 'listing' && <Listing data={data} profile={profile} setProfile={setProfile} />}
      {view === 'inquiries' && <Inquiries onUnread={setUnread} />}
    </>}
  </EventShell>
}

function StatusChip({ status }) {
  const item = STATUS[status] || STATUS.draft
  return <span className={`chip ${item.tone}`}><Icon icon={item.icon} aria-hidden="true" />{item.label}</span>
}
function ListingChip({ listing }) {
  return <span className={`chip ${listing.live ? 'is-success' : 'is-quiet'}`}><span className="chip-dot" aria-hidden="true" />{listing.live ? `Listed · ${listing.daysLeft} day${listing.daysLeft === 1 ? '' : 's'} left` : LISTING[listing.state] || 'Not listed'}</span>
}

function VendorMasthead({ profile, view }) {
  const label = VIEWS.find(([key]) => key === view)?.[3]
  return <header className="masthead surface rise vendor-masthead">
    <span className="masthead-mark vendor-logo" aria-hidden="true">{profile.logo ? <img src={profile.logo.url} alt="" /> : <Icon icon="lucide:store" />}</span>
    <div><p className="eyebrow">{view === 'overview' ? 'Vendor workspace' : label}</p><h1>{profile.businessName || 'Your business'}</h1>
      {view === 'overview' && <p className="page-intro">Set up your profile, send it to VowLink for review, then choose when to appear in the vendor marketplace.</p>}</div>
    <div className="masthead-meta"><StatusChip status={profile.status} /><ListingChip listing={profile.listing} /></div>
  </header>
}

function Activate({ data, onActivated }) {
  const [user] = useState(() => { try { return JSON.parse(localStorage.getItem('user')) || {} } catch { return {} } })
  const [name, setName] = useState(user.displayName || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useErrorToast(error, { title: 'Vendor workspace not turned on' })
  const listing = data.catalog.listing
  async function activate(event) {
    event.preventDefault(); setBusy(true); setError('')
    try { const response = await api.post('/vendors/me/activate', { businessName: name }); onActivated(response.data); toast.success('Vendor workspace ready', { description: 'Your profile is a private draft until you send it for review.' }) }
    catch (err) { setError(apiError(err, 'Could not turn on your vendor workspace. Please try again.')) }
    finally { setBusy(false) }
  }
  return <section className="vendor-activate rise">
    <div className="vendor-activate-copy">
      <p className="event-eyebrow">For event businesses</p>
      <h1>Offer your services on VowLink</h1>
      <p className="event-intro">Photographers, caterers, decorators, venues and every other event business can be found by people planning on VowLink. You keep this account and this sign-in; your vendor workspace sits next to your events.</p>
      <ul className="vendor-points">
        <li><Icon icon="lucide:user-round-check" aria-hidden="true" /><span><strong>Same account</strong>No new password. Switch between your events and your business from the account menu.</span></li>
        <li><Icon icon="lucide:shield-check" aria-hidden="true" /><span><strong>Reviewed listings</strong>VowLink checks every profile before it appears, so planners can trust what they find.</span></li>
        <li><Icon icon="lucide:badge-percent" aria-hidden="true" /><span><strong>{naira(listing.priceNgn)} for {listing.periodDays} days</strong>Free to set up. You pay only when you choose to be listed, and nothing renews by itself.</span></li>
        {data.trialSlotsLeft > 0 && <li><Icon icon="lucide:gift" aria-hidden="true" /><span><strong>First {listing.trialSlots} approved vendors list free for {listing.trialDays} days</strong>{data.trialSlotsLeft} free listing{data.trialSlotsLeft === 1 ? '' : 's'} left. No card needed.</span></li>}
      </ul>
    </div>
    <form className="event-panel event-form vendor-activate-card" onSubmit={activate}>
      <div className="event-form-heading"><h2>Start your vendor workspace</h2><p>You can change everything later. Nothing is public yet.</p></div>
      <label>Business name<input value={name} maxLength={120} onChange={event => setName(event.target.value)} placeholder="For example, Golden Hour Studios" data-autofocus /></label>
      <button type="submit" className="btn is-primary" disabled={busy}>{busy ? 'Setting up…' : 'Turn on vendor workspace'}</button>
      <p className="event-muted">Signed in as {user.email}. Your events are not affected.</p>
    </form>
  </section>
}

function SetupChecklist({ setup }) {
  return <ol className="vendor-checklist" aria-label={`Profile setup, ${setup.done} of ${setup.total} done`}>
    {setup.checks.map(check => <li key={check.label} className={check.done ? 'is-done' : ''}><Icon icon={check.done ? 'lucide:circle-check' : 'lucide:circle'} aria-hidden="true" /><span>{check.label}</span><span className="sr-only">{check.done ? 'done' : 'to do'}</span></li>)}
  </ol>
}

function NextStep({ data, profile, setProfile }) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirm, confirmElement] = useConfirm()
  useErrorToast(error, { title: 'Not sent' })
  const { status, setup, listing } = profile
  async function submit() {
    if (!await confirm({ title: 'Send your profile for review?', description: 'VowLink will check your details and photos. You cannot edit while it is being reviewed; it usually takes one or two working days.', confirmLabel: 'Send for review', icon: 'lucide:send' })) return
    setBusy(true); setError('')
    try { const response = await api.post('/vendors/me/submit'); setProfile(response.data.profile); toast.success('Sent for review', { description: 'We will let you know here when VowLink replies.' }) }
    catch (err) { setError(apiError(err, 'Could not send your profile. Please try again.')) }
    finally { setBusy(false) }
  }
  if (status === 'suspended') return <section className="event-panel vendor-next is-danger"><h2>Your listing is suspended</h2><p>{profile.review.note || 'Contact VowLink support for details.'}</p><p className="event-muted">Your profile, photos and inquiries are kept.</p></section>
  if (status === 'pending_review') return <section className="event-panel vendor-next"><Icon icon="lucide:hourglass" className="vendor-next-mark" aria-hidden="true" /><h2>Waiting for review</h2><p>Sent {shortDate(profile.review.submittedAt)}. VowLink is checking your details. You can still upload photos meanwhile.</p></section>
  if (status === 'approved') {
    if (listing.live) return <section className="event-panel vendor-next is-live"><Icon icon="lucide:sparkles" className="vendor-next-mark" aria-hidden="true" /><h2>You are listed</h2>
      <p>Planners can find you until {shortDate(listing.visibleUntil)}. {listing.state === 'trial' ? 'This is your free trial; nothing is charged when it ends.' : 'Nothing renews automatically.'}</p>
      <div className="vendor-actions"><Link className="btn is-primary" to={`/vendors/${profile.slug}`}>View your public page</Link><Link className="btn" to="/vendor/listing">Manage listing</Link></div></section>
    return <section className="event-panel vendor-next"><Icon icon="lucide:badge-check" className="vendor-next-mark" aria-hidden="true" /><h2>Approved. Choose when to go live</h2>
      <p>{listing.trialAvailable ? `You have a free ${data.catalog.listing.trialDays}-day listing waiting. Start it when you are ready.` : listing.state === 'paused' ? 'Your listing is hidden. Show it again from Listing and billing.' : `List your business for ${naira(data.catalog.listing.priceNgn)} for ${data.catalog.listing.periodDays} days.`}</p>
      <div className="vendor-actions"><button type="button" className="btn is-primary" onClick={() => navigate('/vendor/listing')}>{listing.trialAvailable ? 'Start free listing' : 'Go to listing'}</button></div></section>
  }
  return <section className={`event-panel vendor-next${status === 'changes_requested' || status === 'rejected' ? ' is-warning' : ''}`}>
    {confirmElement}
    <h2>{status === 'changes_requested' ? 'VowLink asked for changes' : status === 'rejected' ? 'Your profile was not approved' : 'Finish your profile'}</h2>
    {profile.review.note && <blockquote className="vendor-review-note"><Icon icon="lucide:message-square-quote" aria-hidden="true" /><p>{profile.review.note}</p></blockquote>}
    <p>{setup.done} of {setup.total} done. Every item is needed before VowLink can review your profile.</p>
    <SetupChecklist setup={setup} />
    <div className="vendor-actions">
      <button type="button" className="btn is-primary" disabled={!setup.ready || busy} onClick={submit}>{busy ? 'Sending…' : status === 'draft' ? 'Send for review' : 'Send again'}</button>
      <Link className="btn" to={setup.checks[4].done ? '/vendor/profile' : '/vendor/portfolio'}>{setup.checks[4].done ? 'Edit profile' : 'Add photos'}</Link>
    </div>
  </section>
}

function Overview({ data, profile, setProfile }) {
  return <div className="vendor-overview">
    <NextStep data={data} profile={profile} setProfile={setProfile} />
    <dl className="vendor-stats">
      <div className="surface"><dt>Profile views</dt><dd>{profile.stats.views}</dd></div>
      <div className="surface"><dt>Inquiries</dt><dd>{profile.stats.inquiries}</dd></div>
      <div className="surface"><dt>New inquiries</dt><dd>{data.unreadInquiries}{data.unreadInquiries > 0 && <Link to="/vendor/inquiries"> Open</Link>}</dd></div>
    </dl>
    {profile.activity.length > 0 && <section className="event-panel vendor-activity"><h2>Recent activity</h2><ul>{profile.activity.slice(0, 6).map((item, index) => <li key={index}><time>{shortDate(item.at)}</time><span>{item.action}{item.note && <small>{item.note}</small>}</span></li>)}</ul></section>}
  </div>
}

// ── Business profile editor ────────────────────────────────────────────────
const toForm = p => ({ businessName: p.businessName, tagline: p.tagline, description: p.description, categories: p.categories, services: p.services,
  primaryCity: p.primaryCity, serviceAreas: p.serviceAreas, priceFromNgn: p.priceFromNgn ?? '', contacts: { ...p.contacts }, socials: { ...p.socials },
  packages: p.packages.map(item => ({ ...item, priceNgn: item.priceNgn ?? '', includes: item.includes.join(', ') })), verificationNote: p.verification.note })
const toPayload = (values, revision) => ({ ...values, revision, priceFromNgn: values.priceFromNgn === '' ? null : Number(values.priceFromNgn),
  packages: values.packages.map(item => ({ id: item.id, name: item.name, description: item.description, priceNgn: item.priceNgn === '' ? null : Number(item.priceNgn), includes: item.includes.split(',').map(text => text.trim()).filter(Boolean) })) })

function TagInput({ label, values, onChange, max, placeholder, suggestions = [] }) {
  const [draft, setDraft] = useState('')
  const add = text => { const value = text.trim(); if (value && !values.includes(value) && values.length < max) onChange([...values, value]); setDraft('') }
  const left = suggestions.filter(item => !values.includes(item))
  return <div className="vendor-tags">
    <span className="event-label-title">{label} <span>({values.length}/{max})</span></span>
    {values.length > 0 && <ul className="tag-list">{values.map(item => <li key={item}><span>{item}</span><button type="button" aria-label={`Remove ${item}`} onClick={() => onChange(values.filter(value => value !== item))}><Icon icon="lucide:x" aria-hidden="true" /></button></li>)}</ul>}
    <div className="tag-add"><input aria-label={`Add to ${label.toLowerCase()}`} value={draft} maxLength={60} placeholder={placeholder} disabled={values.length >= max}
      onChange={event => setDraft(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ',') { event.preventDefault(); add(draft) } }} />
      <button type="button" className="btn" onClick={() => add(draft)} disabled={!draft.trim() || values.length >= max}>Add</button></div>
    {left.length > 0 && values.length < max && <div className="tag-suggestions" aria-label="Suggestions">{left.slice(0, 8).map(item => <button key={item} type="button" className="chip-button" onClick={() => add(item)}><Icon icon="lucide:plus" aria-hidden="true" />{item}</button>)}</div>}
  </div>
}

function ProfileEditor({ profile, catalog, setProfile }) {
  const isCurrent = useEventScope()
  const [values, setValues] = useState(() => toForm(profile))
  const [saved, setSaved] = useState(() => JSON.stringify(toForm(profile)))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirm, confirmElement] = useConfirm()
  const dirty = JSON.stringify(values) !== saved
  const locked = ['pending_review', 'suspended'].includes(profile.status)
  const change = patch => { setNotice(''); setValues(current => ({ ...current, ...patch })) }
  const nested = (key, field, value) => change({ [key]: { ...values[key], [field]: value } })
  const save = useCallback(async () => {
    const renames = profile.status === 'approved' && (values.businessName !== profile.businessName || [...values.categories].sort().join() !== [...profile.categories].sort().join())
    if (renames && !await confirm({ title: 'Send your listing back for review?', description: 'Changing your business name or categories needs a quick check by VowLink. Your listing is hidden until it is approved again; your remaining listing time is kept.', confirmLabel: 'Save and send for review' })) return false
    setBusy(true); setError(''); setNotice('')
    try {
      const response = await api.put('/vendors/me/profile', toPayload(values, profile.revision))
      if (!isCurrent()) return false
      setProfile(response.data.profile); const next = toForm(response.data.profile); setValues(next); setSaved(JSON.stringify(next))
      setNotice(response.data.reReview ? 'Saved and sent for review.' : 'Profile saved.'); return true
    } catch (err) { if (isCurrent()) setError(apiError(err, 'Save interrupted. Your edits are still here.')); return false }
    finally { if (isCurrent()) setBusy(false) }
  }, [values, profile, setProfile, isCurrent, confirm])
  const blocker = useEventLeaveGuard(dirty, busy, isCurrent)
  const suggestions = [...new Set(values.categories.flatMap(key => catalog.categories.find(item => item.key === key)?.services || []))]
  const toggleCategory = key => change({ categories: values.categories.includes(key) ? values.categories.filter(item => item !== key) : values.categories.length >= catalog.limits.categories ? values.categories : [...values.categories, key] })
  const setPackage = (index, patch) => change({ packages: values.packages.map((item, i) => i === index ? { ...item, ...patch } : item) })
  return <>
    {confirmElement}
    {locked && <p className="event-notice">{profile.status === 'pending_review' ? 'Your profile is being reviewed, so editing is paused. You can still add photos.' : 'This profile is suspended. Contact VowLink support.'}</p>}
    <form id="vendor-profile-form" className="event-form vendor-form" onSubmit={event => { event.preventDefault(); save() }}>
      <fieldset className="event-form-fields" disabled={busy || locked}>
        <section className="event-panel">
          <div className="event-form-heading"><h2>About your business</h2><p>This is what planners see first.</p></div>
          <label>Business name<input required maxLength={120} value={values.businessName} onChange={e => change({ businessName: e.target.value })} /></label>
          <label>Short tagline<span>One line, up to 140 characters.</span><input maxLength={140} value={values.tagline} onChange={e => change({ tagline: e.target.value })} placeholder="Warm, candid wedding and party photography" /></label>
          <label>Description<span>At least 60 characters. Tell planners what you do, your style and what makes you different.</span><textarea rows={6} maxLength={2000} value={values.description} onChange={e => change({ description: e.target.value })} />
            <small className="event-muted">{values.description.length}/2000</small></label>
        </section>
        <section className="event-panel">
          <div className="event-form-heading"><h2>Categories and services</h2><p>Choose up to {catalog.limits.categories} categories.</p></div>
          <div className="vendor-category-grid" role="group" aria-label="Categories">
            {catalog.categories.map(item => { const on = values.categories.includes(item.key); return <button key={item.key} type="button" className="chip-button is-large" aria-pressed={on}
              disabled={!on && values.categories.length >= catalog.limits.categories} onClick={() => toggleCategory(item.key)}>{on && <Icon icon="lucide:check" aria-hidden="true" />}{item.label}</button> })}
          </div>
          <TagInput label="Services" values={values.services} onChange={services => change({ services })} max={catalog.limits.services} placeholder="Add a service" suggestions={suggestions} />
          <label>Starting price<span>Optional. The lowest price you usually charge, in naira.</span><input type="number" inputMode="numeric" min={0} value={values.priceFromNgn} onChange={e => change({ priceFromNgn: e.target.value })} placeholder="250000" /></label>
        </section>
        <section className="event-panel">
          <div className="event-form-heading"><h2>Location</h2><p>Where you are based and where you travel to.</p></div>
          <label>City<input maxLength={80} value={values.primaryCity} onChange={e => change({ primaryCity: e.target.value })} placeholder="Lagos" /></label>
          <TagInput label="Also serves" values={values.serviceAreas} onChange={serviceAreas => change({ serviceAreas })} max={catalog.limits.serviceAreas} placeholder="Add a city or state" />
        </section>
        <section className="event-panel">
          <div className="event-form-heading"><h2>Contacts and social links</h2><p>Shown on your public page. Add at least one way to reach you.</p></div>
          <div className="event-field-grid">
            <label>Phone<input type="tel" maxLength={20} value={values.contacts.phone} onChange={e => nested('contacts', 'phone', e.target.value)} placeholder="0803 123 4567" /></label>
            <label>WhatsApp<input type="tel" maxLength={20} value={values.contacts.whatsapp} onChange={e => nested('contacts', 'whatsapp', e.target.value)} placeholder="0803 123 4567" /></label>
            <label>Public email<input type="email" maxLength={160} value={values.contacts.publicEmail} onChange={e => nested('contacts', 'publicEmail', e.target.value)} placeholder="hello@yourbusiness.com" /></label>
            <label>Website<input maxLength={200} value={values.contacts.website} onChange={e => nested('contacts', 'website', e.target.value)} placeholder="yourbusiness.com" /></label>
            <label>Instagram<input maxLength={80} value={values.socials.instagram} onChange={e => nested('socials', 'instagram', e.target.value)} placeholder="@yourbusiness" /></label>
            <label>Facebook<input maxLength={80} value={values.socials.facebook} onChange={e => nested('socials', 'facebook', e.target.value)} /></label>
            <label>TikTok<input maxLength={80} value={values.socials.tiktok} onChange={e => nested('socials', 'tiktok', e.target.value)} /></label>
            <label>X<input maxLength={80} value={values.socials.x} onChange={e => nested('socials', 'x', e.target.value)} /></label>
          </div>
        </section>
        <section className="event-panel">
          <div className="event-form-heading"><h2>Packages</h2><p>Optional. Up to {catalog.limits.packages} packages planners can ask about.</p></div>
          {values.packages.map((item, index) => <fieldset key={item.id || `new-${index}`} className="vendor-package-edit">
            <legend className="sr-only">Package {index + 1}</legend>
            <div className="event-field-grid"><label>Package name<input required maxLength={80} value={item.name} onChange={e => setPackage(index, { name: e.target.value })} /></label>
              <label>Price (₦)<span>Leave empty for “Ask for price”.</span><input type="number" min={0} inputMode="numeric" value={item.priceNgn} onChange={e => setPackage(index, { priceNgn: e.target.value })} /></label></div>
            <label>Description<input maxLength={400} value={item.description} onChange={e => setPackage(index, { description: e.target.value })} /></label>
            <label>What is included<span>Separate items with commas.</span><input maxLength={600} value={item.includes} onChange={e => setPackage(index, { includes: e.target.value })} placeholder="6 hours, 200 edited photos" /></label>
            <button type="button" className="btn is-ghost is-danger-text" onClick={() => change({ packages: values.packages.filter((_, i) => i !== index) })}><Icon icon="lucide:trash-2" aria-hidden="true" />Remove package</button>
          </fieldset>)}
          {values.packages.length < catalog.limits.packages && <button type="button" className="btn" onClick={() => change({ packages: [...values.packages, { name: '', priceNgn: '', description: '', includes: '' }] })}><Icon icon="lucide:plus" aria-hidden="true" />Add a package</button>}
        </section>
        <section className="event-panel">
          <div className="event-form-heading"><h2>Note for the VowLink reviewer</h2><p>Private. For example your CAC number, years in business or where reviewers can see your past work.</p></div>
          <label className="sr-only" htmlFor="vendor-review-note">Note for the reviewer</label>
          <textarea id="vendor-review-note" rows={3} maxLength={1000} value={values.verificationNote} onChange={e => change({ verificationNote: e.target.value })} />
        </section>
      </fieldset>
    </form>
    {!locked && <SaveBar form="vendor-profile-form" busy={busy} dirty={dirty} notice={notice} error={error} label="Save profile" region="Save vendor profile" />}
    <UnsavedSetupDialog blocker={blocker} busy={busy} dirty={dirty} error={error} save={save} isCurrent={isCurrent} completed />
  </>
}

// ── Portfolio ──────────────────────────────────────────────────────────────
function Portfolio({ profile, limits, setProfile }) {
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [confirm, confirmElement] = useConfirm()
  const input = useRef(null)
  const kind = useRef('portfolio')
  useErrorToast(error, { title: 'Image not saved' })
  const locked = profile.status === 'suspended'
  const pick = which => { kind.current = which; input.current.value = ''; input.current.click() }
  async function upload(files) {
    setError('')
    const list = [...files].slice(0, kind.current === 'portfolio' ? limits.portfolio - profile.portfolio.length : 1)
    for (const file of list) {
      setBusy(kind.current)
      try { const image = await readImage(file); const response = await api.post('/vendors/me/images', { kind: kind.current, image }); setProfile(response.data.profile) }
      catch (err) { setError(apiError(err, err.message || 'Could not upload that image.')); break }
    }
    setBusy('')
  }
  async function remove(image, label) {
    if (!await confirm({ title: `Remove this ${label}?`, description: 'It is removed from your profile straight away.', confirmLabel: 'Remove', tone: 'danger' })) return
    setBusy(image.id); setError('')
    try { const response = await api.delete(`/vendors/me/images/${image.id}`); setProfile(response.data.profile) }
    catch (err) { setError(apiError(err, 'Could not remove that image.')) }
    finally { setBusy('') }
  }
  const count = profile.portfolio.length
  return <div className="vendor-portfolio">
    {confirmElement}
    <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden data-testid="vendor-image-input" onChange={event => upload(event.target.files)} />
    <section className="event-panel vendor-brand-images">
      <div className="event-form-heading"><h2>Logo and cover</h2><p>Optional. JPEG, PNG or WebP up to 5 MB. Your first portfolio photo is used as the cover if you skip it.</p></div>
      <div className="vendor-brand-row">
        {[['logo', 'logo'], ['cover', 'cover photo']].map(([key, label]) => <div key={key} className={`vendor-brand-slot is-${key}`}>
          {profile[key] ? <img src={profile[key].url} alt={`Your ${label}`} /> : <span className="vendor-empty-image"><Icon icon={key === 'logo' ? 'lucide:store' : 'lucide:image'} aria-hidden="true" /></span>}
          <div className="vendor-actions"><button type="button" className="btn" disabled={Boolean(busy) || locked} onClick={() => pick(key)}>{busy === key ? 'Uploading…' : profile[key] ? `Replace ${label}` : `Add ${label}`}</button>
            {profile[key] && <button type="button" className="btn is-ghost" disabled={Boolean(busy)} onClick={() => remove(profile[key], label)}>Remove</button>}</div>
        </div>)}
      </div>
    </section>
    <section className="event-panel">
      <div className="event-section-heading"><div><h2>Portfolio</h2><p className="event-muted">{count} of {limits.portfolio} photos{count < 3 ? ` · add ${3 - count} more to send for review` : ''}. Use your own recent work.</p></div>
        <button type="button" className="btn is-primary" disabled={Boolean(busy) || count >= limits.portfolio || locked} onClick={() => pick('portfolio')}><Icon icon="lucide:upload" aria-hidden="true" />{busy === 'portfolio' ? 'Uploading…' : 'Add photos'}</button></div>
      {count === 0 ? <div className="empty-state vendor-empty"><Icon icon="lucide:images" aria-hidden="true" /><p>No photos yet. Add at least three of your best recent events.</p></div>
        : <ul className="vendor-gallery">{profile.portfolio.map((image, index) => <li key={image.id}><img src={image.url} alt={image.caption || `Portfolio photo ${index + 1}`} loading="lazy" />
          <button type="button" className="hdr-icon-btn vendor-gallery-remove" aria-label={`Remove portfolio photo ${index + 1}`} disabled={Boolean(busy)} onClick={() => remove(image, 'photo')}><Icon icon="lucide:trash-2" aria-hidden="true" /></button></li>)}</ul>}
    </section>
  </div>
}

// ── Listing and billing ────────────────────────────────────────────────────
function Listing({ data, profile, setProfile }) {
  const isCurrent = useEventScope()
  const [params, setParams] = useSearchParams()
  const [payments, setPayments] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [confirm, confirmElement] = useConfirm()
  const [reload, setReload] = useState(0)
  useErrorToast(error, { title: 'Listing not changed' })
  const terms = data.catalog.listing
  const listing = profile.listing
  useEffect(() => {
    let active = true
    api.get('/vendors/me/listing/payments').then(response => { if (active && isCurrent()) setPayments(response.data) }).catch(() => { if (active && isCurrent()) setPayments({ payments: [], failed: true }) })
    return () => { active = false }
  }, [reload, isCurrent])
  // Returning from checkout: confirm the payment with the server, never trust the URL alone.
  const reference = params.get('reference')
  useEffect(() => {
    if (!reference) return undefined
    let active = true
    setBusy('verify')
    api.get(`/vendors/me/listing/verify/${encodeURIComponent(reference)}`).then(response => {
      if (!active || !isCurrent()) return
      if (response.data.profile) setProfile(response.data.profile)
      const status = response.data.payment.status
      if (status === 'success') toast.success('Payment received', { description: `You are listed for ${terms.periodDays} more days. Nothing renews automatically.` })
      else if (status === 'pending') toast('Payment still processing', { description: 'We will update your listing as soon as Paystack confirms it.' })
      else toast.error('Payment not completed', { description: 'Nothing was charged for this listing period. You can try again.' })
      setReload(value => value + 1)
    }).catch(err => { if (active && isCurrent()) setError(apiError(err, 'Could not confirm your payment. Refresh to check again.')) })
      .finally(() => { if (active && isCurrent()) { setBusy(''); setParams({}, { replace: true }) } })
    return () => { active = false }
  }, [reference, isCurrent, setProfile, setParams, terms.periodDays])
  async function act(kind) {
    setError('')
    if (kind === 'trial' && !await confirm({ title: `Start your free ${terms.trialDays}-day listing?`, icon: 'lucide:gift', confirmLabel: 'Start free listing',
      description: `Your profile appears in the VowLink marketplace from now for ${terms.trialDays} days. No card or payment details are taken. When it ends your listing is simply hidden; nothing is charged, and your profile is kept.` })) return
    if (kind === 'pause' && !await confirm({ title: 'Hide your listing?', description: 'Planners will not find you until you show it again. Your profile, photos and inquiries are kept, and no refund is due for hidden days.', confirmLabel: 'Hide listing' })) return
    if (kind === 'checkout' && !await confirm({ title: `Pay ${naira(terms.priceNgn)} for ${terms.periodDays} days?`, icon: 'lucide:credit-card', confirmLabel: 'Continue to Paystack',
      description: `A one-off payment through Paystack. It is not a subscription and VowLink does not save your card, so nothing is charged again unless you pay for another period.` })) return
    setBusy(kind)
    try {
      if (kind === 'checkout') { const response = await api.post('/vendors/me/listing/checkout', {}); window.location.assign(response.data.authorizationUrl); return }
      const response = await api.post(`/vendors/me/listing/${kind}`, kind === 'trial' ? { consent: true } : {})
      setProfile(response.data.profile)
      toast.success(kind === 'trial' ? 'You are listed' : kind === 'pause' ? 'Listing hidden' : 'Listing visible again', { description: kind === 'trial' ? `Free until ${shortDate(response.data.profile.listing.trialEndsAt)}.` : undefined })
    } catch (err) { setError(apiError(err, 'Could not update your listing. Please try again.')) }
    finally { if (kind !== 'checkout') setBusy('') }
  }
  const approved = profile.status === 'approved'
  const canPay = approved && (!listing.visibleUntil || new Date(listing.visibleUntil) - Date.now() < 5 * 86400000) && payments?.checkoutConfigured !== false
  return <div className="vendor-listing">
    {confirmElement}
    <section className={`event-panel vendor-listing-status${listing.live ? ' is-live' : ''}`}>
      <div><p className="eyebrow">Marketplace listing</p><h2>{busy === 'verify' ? 'Confirming your payment…' : listing.live ? `Listed until ${shortDate(listing.visibleUntil)}` : LISTING[listing.state]}</h2>
        <p className="event-muted">{!approved ? 'Your profile must be approved by VowLink before it can be listed.'
          : listing.live ? `${listing.daysLeft} day${listing.daysLeft === 1 ? '' : 's'} left${listing.state === 'trial' ? ' on your free trial' : ''}. When the time ends your listing is hidden and nothing is charged.`
          : listing.state === 'paused' ? 'You hid your listing. Your remaining time keeps counting down.' : 'Your profile and photos are kept while you are not listed.'}</p></div>
      <div className="vendor-actions">
        {listing.live && <Link className="btn" to={`/vendors/${profile.slug}`}>View public page</Link>}
        {listing.live && <button type="button" className="btn is-ghost" disabled={Boolean(busy)} onClick={() => act('pause')}>Hide listing</button>}
        {approved && listing.state === 'paused' && <button type="button" className="btn is-primary" disabled={Boolean(busy)} onClick={() => act('resume')}>Show listing again</button>}
      </div>
    </section>
    <div className="vendor-offer-grid">
      {listing.trialAvailable && <section className="event-panel vendor-offer is-featured">
        <span className="chip is-accent"><Icon icon="lucide:gift" aria-hidden="true" />Early vendor offer</span>
        <h2>Free for {terms.trialDays} days</h2>
        <p>You are one of the first {terms.trialSlots} approved vendors. Start your free listing whenever you are ready.</p>
        <ul className="vendor-terms"><li>No card or payment details</li><li>Hidden automatically after {terms.trialDays} days</li><li>Never turns into a paid plan by itself</li></ul>
        <button type="button" className="btn is-primary" disabled={Boolean(busy)} onClick={() => act('trial')}>{busy === 'trial' ? 'Starting…' : 'Start free listing'}</button>
      </section>}
      <section className="event-panel vendor-offer">
        <h2>{naira(terms.priceNgn)} <small>for {terms.periodDays} days</small></h2>
        <p>Pay for one listing period at a time through Paystack. Renew whenever you like in the last 5 days; unused days carry over.</p>
        <ul className="vendor-terms"><li>One-off payment, not a subscription</li><li>VowLink never saves your card</li><li>Ending or hiding a listing never deletes your profile</li></ul>
        <button type="button" className={`btn${listing.trialAvailable ? '' : ' is-primary'}`} disabled={!canPay || Boolean(busy)} onClick={() => act('checkout')}>{busy === 'checkout' ? 'Opening Paystack…' : listing.visibleUntil && new Date(listing.visibleUntil) > new Date() ? `Add ${terms.periodDays} days` : `Pay ${naira(terms.priceNgn)}`}</button>
        {!approved && <p className="event-muted">Available once your profile is approved.</p>}
        {approved && !canPay && listing.visibleUntil && <p className="event-muted">Listed until {shortDate(listing.visibleUntil)}. You can add {terms.periodDays} paid days in the last 5 days; they start when the current time ends.</p>}
      </section>
    </div>
    <section className="event-panel">
      <h2>Payment history</h2>
      {!payments ? <p className="event-muted" role="status">Loading…</p> : payments.payments.length === 0 ? <p className="event-muted">No payments yet.</p>
        : <ul className="vendor-payments">{payments.payments.map(item => <li key={item.reference}><span><strong>{naira(item.amountNgn)}</strong> · {item.periodDays} days<small>{shortDate(item.createdAt)} · {item.reference}</small></span>
          <span className={`chip ${item.status === 'success' ? 'is-success' : item.status === 'pending' || item.status === 'initialized' ? 'is-quiet' : 'is-danger'}`}>{item.status === 'success' ? `Paid · until ${shortDate(item.periodEnd)}` : item.status === 'initialized' ? 'Not completed' : item.status === 'pending' ? 'Processing' : 'Not charged'}</span></li>)}</ul>}
    </section>
  </div>
}

// ── Inquiries ──────────────────────────────────────────────────────────────
function Inquiries({ onUnread }) {
  const isCurrent = useEventScope()
  const [filter, setFilter] = useState('')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  useErrorToast(error, { title: 'Inquiries not updated' })
  useEffect(() => {
    let active = true
    setData(null)
    api.get('/vendors/me/inquiries', { params: filter ? { status: filter } : {} }).then(response => { if (active && isCurrent()) { setData(response.data); onUnread(response.data.unread) } })
      .catch(err => { if (active && isCurrent()) setError(apiError(err, 'Could not load inquiries.')) })
    return () => { active = false }
  }, [filter, refresh, isCurrent, onUnread])
  async function mark(item, status) {
    try { await api.patch(`/vendors/me/inquiries/${item.id}`, { status }); setRefresh(value => value + 1) }
    catch (err) { setError(apiError(err, 'Could not update that inquiry.')) }
  }
  return <section className="event-panel vendor-inquiries">
    <div className="event-section-heading"><div><h2>Inquiries</h2><p className="event-muted">Messages from planners who found you on VowLink. Reply to them directly by email, phone or WhatsApp.</p></div>
      <div className="segmented" role="group" aria-label="Show">{[['', 'Open'], ['new', 'New'], ['archived', 'Archived']].map(([key, label]) => <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}</div></div>
    {!data && !error && <p className="event-muted" role="status">Loading…</p>}
    {data && data.inquiries.length === 0 && <div className="empty-state vendor-empty"><Icon icon="lucide:inbox" aria-hidden="true" /><p>{filter === 'archived' ? 'No archived inquiries.' : 'No inquiries yet. Once you are listed, planners can contact you from your public page.'}</p></div>}
    {data && data.inquiries.length > 0 && <ul className="vendor-inquiry-list">{data.inquiries.map(item => <li key={item.id} className={item.status === 'new' ? 'is-new' : ''}>
      <header><div><strong>{item.name}</strong>{item.status === 'new' && <span className="chip is-accent">New</span>}<small>{shortDate(item.createdAt)}</small></div>
        <div className="vendor-actions">{item.status === 'new' && <button type="button" className="btn is-ghost" onClick={() => mark(item, 'read')}>Mark as read</button>}
          {item.status !== 'archived' ? <button type="button" className="btn is-ghost" onClick={() => mark(item, 'archived')}>Archive</button> : <button type="button" className="btn is-ghost" onClick={() => mark(item, 'read')}>Restore</button>}</div></header>
      <dl className="vendor-inquiry-facts">{item.eventType && <div><dt>Event</dt><dd>{item.eventType}</dd></div>}{item.eventDate && <div><dt>Date</dt><dd>{shortDate(item.eventDate)}</dd></div>}
        {item.guests !== null && <div><dt>Guests</dt><dd>{item.guests}</dd></div>}{item.packageName && <div><dt>Package</dt><dd>{item.packageName}</dd></div>}</dl>
      <p className="vendor-inquiry-message">{item.message}</p>
      <div className="vendor-contact-row"><a className="btn" href={`mailto:${item.email}`}><Icon icon="lucide:mail" aria-hidden="true" />{item.email}</a>
        {item.phone && <a className="btn" href={`tel:+${item.phone}`}><Icon icon="lucide:phone" aria-hidden="true" />Call</a>}
        {item.phone && <a className="btn" href={whatsappLink(item.phone)} target="_blank" rel="noreferrer"><Icon icon="lucide:message-circle" aria-hidden="true" />WhatsApp</a>}</div>
    </li>)}</ul>}
  </section>
}
