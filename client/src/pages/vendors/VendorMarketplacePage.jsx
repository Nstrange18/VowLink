import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import { toast } from '../../utils/toast'
import useErrorToast from '../../utils/useErrorToast'
import EventShell from '../events/EventShell'
import { DialogAlert, LoadFailed, Sheet } from '../events/EventUi'
import { apiError, naira, shortDate, whatsappLink } from './vendorFormat'
import '../events/eventStudio.css'
import './vendors.css'

// Free public vendor discovery (Milestone 4). Works signed in or out.
const readUser = () => { try { return JSON.parse(localStorage.getItem('user')) || null } catch { return null } }

export default function VendorMarketplacePage() {
  const { slug } = useParams()
  return slug ? <VendorPage key={slug} slug={slug} /> : <Browse />
}

function VendorCard({ vendor }) {
  return <li className="vendor-card surface">
    <Link to={`/vendors/${vendor.slug}`} className="vendor-card-link">
      <span className="vendor-card-cover">{vendor.cover ? <img src={vendor.cover} alt="" loading="lazy" /> : <Icon icon="lucide:store" aria-hidden="true" />}</span>
      <span className="vendor-card-body">
        <span className="vendor-card-meta">{vendor.categories.map(item => item.label).join(' · ')}</span>
        <strong>{vendor.businessName}{vendor.verified && <Icon icon="lucide:badge-check" className="vendor-verified" aria-label="Verified by VowLink" role="img" />}</strong>
        {vendor.tagline && <span className="vendor-card-tagline">{vendor.tagline}</span>}
        <span className="vendor-card-foot"><span><Icon icon="lucide:map-pin" aria-hidden="true" />{vendor.primaryCity}</span>{vendor.priceFromNgn !== null && <span>From {naira(vendor.priceFromNgn)}</span>}</span>
      </span>
    </Link>
  </li>
}

function Browse() {
  const [params, setParams] = useSearchParams()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [q, setQ] = useState(params.get('q') || '')
  useErrorToast(data ? '' : error, { title: 'Could not load vendors' })
  const query = params.toString()
  useEffect(() => {
    let active = true
    setError('')
    api.get(`/marketplace/vendors?${query}`).then(response => { if (active) setData(response.data) }).catch(err => { if (active) setError(apiError(err, 'Could not load vendors.')) })
    return () => { active = false }
  }, [query, retry])
  const set = (key, value) => { const next = new URLSearchParams(params); if (value) next.set(key, value); else next.delete(key); next.delete('page'); setParams(next) }
  const filtered = ['q', 'category', 'city', 'verified', 'maxPrice'].some(key => params.get(key))
  return <EventShell bare workspace="marketplace" className="vendor-market" title="Find vendors">
    <header className="vendor-market-hero rise">
      <p className="event-eyebrow">Vendor marketplace</p>
      <h1>Find vendors for your event</h1>
      <p className="event-intro">Photographers, caterers, decorators, venues and more, reviewed by VowLink. Browsing and contacting vendors is always free.</p>
      <form className="vendor-search" role="search" onSubmit={event => { event.preventDefault(); set('q', q.trim()) }}>
        <Icon icon="lucide:search" aria-hidden="true" />
        <input type="search" aria-label="Search vendors" value={q} maxLength={60} onChange={event => setQ(event.target.value)} placeholder="Search by name, service or city" />
        <button type="submit" className="btn is-primary">Search</button>
      </form>
    </header>
    <div className="vendor-filters" role="group" aria-label="Filters">
      <label><span className="sr-only">Category</span><select value={params.get('category') || ''} onChange={event => set('category', event.target.value)}>
        <option value="">All categories</option>{data?.categories.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label>
      <label><span className="sr-only">City</span><select value={params.get('city') || ''} onChange={event => set('city', event.target.value)}>
        <option value="">Anywhere</option>{data?.cities.map(city => <option key={city} value={city}>{city}</option>)}</select></label>
      <label><span className="sr-only">Sort</span><select value={params.get('sort') || ''} onChange={event => set('sort', event.target.value)}>
        <option value="">Recommended</option><option value="price">Lowest starting price</option><option value="name">Name A to Z</option></select></label>
      <button type="button" className="chip-button" aria-pressed={params.get('verified') === 'true'} onClick={() => set('verified', params.get('verified') === 'true' ? '' : 'true')}>
        <Icon icon="lucide:badge-check" aria-hidden="true" />Verified only</button>
      {filtered && <button type="button" className="btn is-ghost" onClick={() => { setQ(''); setParams({}) }}>Clear filters</button>}
    </div>
    {!data && !error && <div className="event-panel event-skeleton" role="status" aria-label="Loading vendors"><span /><span /><span /></div>}
    {!data && error && <LoadFailed title="Vendors did not load" retry={() => setRetry(value => value + 1)} />}
    {data && <>
      <p className="vendor-count" role="status">{data.total === 0 ? 'No vendors found' : `${data.total} vendor${data.total === 1 ? '' : 's'}`}</p>
      {data.total === 0 ? <div className="event-panel empty-state vendor-empty"><Icon icon="lucide:search-x" aria-hidden="true" /><p>No listed vendors match. Try another category or city.</p></div>
        : <ul className="vendor-grid">{data.vendors.map(vendor => <VendorCard key={vendor.slug} vendor={vendor} />)}</ul>}
      {data.pages > 1 && <nav className="vendor-pages" aria-label="Pages">
        <button type="button" className="btn" disabled={data.page <= 1} onClick={() => { const next = new URLSearchParams(params); next.set('page', data.page - 1); setParams(next) }}>Previous</button>
        <span>Page {data.page} of {data.pages}</span>
        <button type="button" className="btn" disabled={data.page >= data.pages} onClick={() => { const next = new URLSearchParams(params); next.set('page', data.page + 1); setParams(next) }}>Next</button></nav>}
    </>}
    <aside className="vendor-cta surface"><div><h2>Run an event business?</h2><p className="event-muted">List your services with your VowLink account. Free to set up.</p></div><Link className="btn" to="/vendor">Become a vendor</Link></aside>
  </EventShell>
}

function VendorPage({ slug }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [packageName, setPackageName] = useState('')
  const [reporting, setReporting] = useState(false)
  const [photo, setPhoto] = useState(null)
  useEffect(() => {
    let active = true
    setError('')
    api.get(`/marketplace/vendors/${encodeURIComponent(slug)}`).then(response => { if (active) setData(response.data) })
      .catch(err => { if (active) setError(err.response?.status === 404 ? 'missing' : apiError(err, 'Could not load this vendor.')) })
    return () => { active = false }
  }, [slug, retry])
  useErrorToast(data || error === 'missing' ? '' : error, { title: 'Could not load this vendor' })
  const vendor = data?.vendor
  const ask = name => { setPackageName(name); document.getElementById('vendor-contact')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }); setTimeout(() => document.getElementById('inquiry-message')?.focus(), 300) }
  return <EventShell bare workspace="marketplace" className="vendor-market" title={vendor?.businessName || 'Vendor'}>
    <p className="vendor-back"><Link to="/vendors"><Icon icon="lucide:arrow-left" aria-hidden="true" />All vendors</Link></p>
    {!data && !error && <div className="event-panel event-skeleton" role="status" aria-label="Loading vendor"><span /><span /><span /></div>}
    {error === 'missing' && <section className="event-panel empty-state vendor-empty"><Icon icon="lucide:store" aria-hidden="true" /><h1>This vendor is not listed right now</h1><p className="event-muted">Their listing may have ended or be under review.</p><Link className="btn" to="/vendors">Browse other vendors</Link></section>}
    {error && error !== 'missing' && <LoadFailed title="This vendor did not load" retry={() => setRetry(value => value + 1)} />}
    {vendor && <>
      {vendor.isOwner && <p className="event-notice">This is your public page as planners see it. <Link to="/vendor">Back to your vendor workspace</Link></p>}
      <header className="vendor-hero rise">
        <div className="vendor-hero-cover">{vendor.cover ? <img src={vendor.cover} alt="" /> : null}</div>
        <div className="vendor-hero-body">
          <span className="vendor-logo is-large" aria-hidden="true">{vendor.logo ? <img src={vendor.logo} alt="" /> : <Icon icon="lucide:store" />}</span>
          <div>
            <p className="event-eyebrow">{vendor.categories.map(item => item.label).join(' · ')}</p>
            <h1>{vendor.businessName}{vendor.verified && <span className="chip is-success vendor-verified-chip"><Icon icon="lucide:badge-check" aria-hidden="true" />Verified</span>}</h1>
            {vendor.tagline && <p className="event-intro">{vendor.tagline}</p>}
            <p className="vendor-hero-facts"><span><Icon icon="lucide:map-pin" aria-hidden="true" />{vendor.primaryCity}{vendor.serviceAreas.length > 0 && `, also ${vendor.serviceAreas.join(', ')}`}</span>
              {vendor.priceFromNgn !== null && <span><Icon icon="lucide:tag" aria-hidden="true" />From {naira(vendor.priceFromNgn)}</span>}
              <span><Icon icon="lucide:calendar" aria-hidden="true" />On VowLink since {shortDate(vendor.memberSince)}</span></p>
          </div>
        </div>
      </header>
      <div className="vendor-layout">
        <div className="vendor-main">
          <section className="event-panel"><h2>About</h2><p className="vendor-description">{vendor.description}</p>
            {vendor.services.length > 0 && <><h3>Services</h3><ul className="tag-list is-static">{vendor.services.map(item => <li key={item}><span>{item}</span></li>)}</ul></>}</section>
          {vendor.portfolio.length > 0 && <section className="event-panel vendor-portfolio"><div className="vendor-section-head"><h2>Portfolio</h2><small>{vendor.portfolio.length} photo{vendor.portfolio.length === 1 ? '' : 's'} · tap to enlarge</small></div>
            <ul className={`vendor-gallery is-public is-mosaic count-${Math.min(vendor.portfolio.length, 5)}`}>{vendor.portfolio.map((image, index) => <li key={image.id}>
            <button type="button" onClick={() => setPhoto(image)} aria-label={`Open photo ${index + 1}`}><img src={image.url} alt={image.caption || `${vendor.businessName} photo ${index + 1}`} loading="lazy" /><span className="vendor-gallery-zoom" aria-hidden="true"><Icon icon="lucide:maximize-2" /></span></button></li>)}</ul></section>}
          {vendor.packages.length > 0 && <section className="event-panel vendor-packages-panel"><div className="vendor-section-head"><h2>Packages</h2><small>Prices are a starting point; confirm details with the vendor.</small></div><ul className="vendor-packages">{vendor.packages.map(item => <li key={item.id} className="vendor-package">
            <div className="vendor-package-head"><h3>{item.name}</h3><p className="vendor-package-price">{item.priceNgn !== null ? <><small>From</small>{naira(item.priceNgn)}</> : 'Ask for price'}</p></div>
            {item.description && <p className="vendor-package-note">{item.description}</p>}
            {item.includes.length > 0 && <ul className="vendor-package-includes">{item.includes.map(text => <li key={text}><Icon icon="lucide:check" aria-hidden="true" />{text}</li>)}</ul>}
            {!vendor.isOwner && <button type="button" className="btn" onClick={() => ask(item.name)}>Ask about this package</button>}
          </li>)}</ul></section>}
        </div>
        <aside className="vendor-side">
          <ContactLinks vendor={vendor} />
          {!vendor.isOwner && <InquiryForm slug={slug} vendor={vendor} packageName={packageName} setPackageName={setPackageName} />}
          <button type="button" className="btn is-ghost vendor-report-link" onClick={() => setReporting(true)}><Icon icon="lucide:flag" aria-hidden="true" />Report this listing</button>
        </aside>
      </div>
      {reporting && <ReportSheet slug={slug} reasons={data.reportReasons} onClose={() => setReporting(false)} />}
      {photo && <Sheet title={vendor.businessName} onClose={() => setPhoto(null)} className="vendor-photo-sheet"><img src={photo.url} alt={photo.caption || 'Portfolio photo'} /></Sheet>}
    </>}
  </EventShell>
}

function ContactLinks({ vendor }) {
  const { contacts, socials } = vendor
  const links = [
    contacts.whatsapp && { href: whatsappLink(contacts.whatsapp), icon: 'lucide:message-circle', label: 'WhatsApp', external: true },
    contacts.phone && { href: `tel:+${contacts.phone}`, icon: 'lucide:phone', label: 'Call' },
    contacts.publicEmail && { href: `mailto:${contacts.publicEmail}`, icon: 'lucide:mail', label: 'Email' },
    contacts.website && { href: contacts.website, icon: 'lucide:globe', label: 'Website', external: true },
    socials.instagram && { href: `https://instagram.com/${socials.instagram}`, icon: 'lucide:instagram', label: 'Instagram', external: true },
    socials.facebook && { href: `https://facebook.com/${socials.facebook}`, icon: 'lucide:facebook', label: 'Facebook', external: true },
    socials.tiktok && { href: `https://tiktok.com/@${socials.tiktok}`, icon: 'simple-icons:tiktok', label: 'TikTok', external: true },
    socials.x && { href: `https://x.com/${socials.x}`, icon: 'simple-icons:x', label: 'X', external: true },
  ].filter(Boolean)
  if (!links.length) return null
  return <section className="event-panel vendor-contact-links"><h2>Contact {vendor.businessName}</h2>
    <ul>{links.map(link => <li key={link.label}><a className="btn" href={link.href} {...(link.external ? { target: '_blank', rel: 'noopener noreferrer nofollow' } : {})}><Icon icon={link.icon} aria-hidden="true" />{link.label}</a></li>)}</ul>
    <p className="event-muted">Contact is free. VowLink does not take payments for vendors; agree terms with them directly.</p></section>
}

function InquiryForm({ slug, vendor, packageName, setPackageName }) {
  const [user] = useState(readUser)
  const blank = { name: user?.displayName || '', email: user?.email || '', phone: '', eventType: '', eventDate: '', guests: '', message: '', website: '' }
  const [values, setValues] = useState(blank)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  useErrorToast(error, { title: 'Message not sent' })
  const change = patch => setValues(current => ({ ...current, ...patch }))
  async function send(event) {
    event.preventDefault(); setBusy(true); setError('')
    try { await api.post(`/marketplace/vendors/${encodeURIComponent(slug)}/inquiries`, { ...values, packageName }); setSent(true); toast.success('Message sent', { description: `${vendor.businessName} will reply to ${values.email}.` }) }
    catch (err) { setError(apiError(err, 'Could not send your message. Please try again.')) }
    finally { setBusy(false) }
  }
  if (sent) return <section className="event-panel vendor-sent" role="status"><Icon icon="lucide:mail-check" aria-hidden="true" /><h2>Message sent</h2>
    <p className="event-muted">{vendor.businessName} will reply to {values.email}. VowLink does not share your details with anyone else.</p>
    <button type="button" className="btn" onClick={() => { setSent(false); change({ message: '' }); setPackageName('') }}>Send another message</button></section>
  return <form id="vendor-contact" className="event-panel event-form vendor-inquiry-form" onSubmit={send}>
    <div className="event-form-heading"><h2>Send a message</h2><p>Free, and it goes straight to the vendor.</p></div>
    <fieldset className="event-form-fields" disabled={busy}>
      <label>Your name<input required maxLength={120} value={values.name} onChange={e => change({ name: e.target.value })} autoComplete="name" /></label>
      <label>Email<input required type="email" maxLength={160} value={values.email} onChange={e => change({ email: e.target.value })} autoComplete="email" /></label>
      <label>Phone <span>(optional)</span><input type="tel" maxLength={20} value={values.phone} onChange={e => change({ phone: e.target.value })} autoComplete="tel" /></label>
      <div className="event-field-grid">
        <label>Event type<input maxLength={60} value={values.eventType} onChange={e => change({ eventType: e.target.value })} placeholder="Wedding" /></label>
        <label>Date<input type="date" value={values.eventDate} onChange={e => change({ eventDate: e.target.value })} /></label>
      </div>
      <div className="event-field-grid">
        <label>Guests<input type="number" min={0} inputMode="numeric" value={values.guests} onChange={e => change({ guests: e.target.value })} /></label>
        {vendor.packages.length > 0 && <label>Package<select value={packageName} onChange={e => setPackageName(e.target.value)}><option value="">Not sure yet</option>{vendor.packages.map(item => <option key={item.id} value={item.name}>{item.name}</option>)}</select></label>}
      </div>
      <label>Message<textarea id="inquiry-message" required minLength={10} maxLength={2000} rows={4} value={values.message} onChange={e => change({ message: e.target.value })} placeholder="Tell them about your event and what you need." /></label>
      <label className="vendor-honeypot" aria-hidden="true">Website<input tabIndex={-1} autoComplete="off" value={values.website} onChange={e => change({ website: e.target.value })} /></label>
    </fieldset>
    <button type="submit" className="btn is-primary" disabled={busy}>{busy ? 'Sending…' : 'Send message'}</button>
  </form>
}

function ReportSheet({ slug, reasons, onClose }) {
  const [values, setValues] = useState({ reason: '', message: '', email: readUser()?.email || '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function send(event) {
    event.preventDefault(); setBusy(true); setError('')
    try { await api.post(`/marketplace/vendors/${encodeURIComponent(slug)}/reports`, values); toast.success('Report received', { description: 'Thank you. VowLink reviews every report.' }); onClose() }
    catch (err) { setError(apiError(err, 'Could not send your report. Please try again.')) }
    finally { setBusy(false) }
  }
  return <Sheet title="Report this listing" onClose={onClose}>
    <form className="sheet-form event-form" onSubmit={send}>
      <DialogAlert title="Report not sent">{error}</DialogAlert>
      <fieldset className="event-form-fields" disabled={busy}>
        <label>What is wrong?<select required value={values.reason} onChange={e => setValues({ ...values, reason: e.target.value })} data-autofocus><option value="" disabled>Choose a reason</option>{reasons.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label>
        <label>Details<textarea required minLength={10} maxLength={1200} rows={4} value={values.message} onChange={e => setValues({ ...values, message: e.target.value })} /></label>
        <label>Your email <span>(optional, if we need to follow up)</span><input type="email" maxLength={160} value={values.email} onChange={e => setValues({ ...values, email: e.target.value })} /></label>
      </fieldset>
      <div className="sheet-actions"><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" className="btn is-primary" disabled={busy}>{busy ? 'Sending…' : 'Send report'}</button></div>
    </form>
  </Sheet>
}
