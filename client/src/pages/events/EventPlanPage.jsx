import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import { useEventScope } from './eventScope'
import UiGlyph from './UiGlyph'
import useErrorToast from '../../utils/useErrorToast'
import { LoadFailed } from './EventUi'

// Plan, checkout and publishing for one event. Prices, limits and payment
// results always come from the server; nothing here assumes a payment worked.
const naira = amount => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(amount)
const PLAN_COPY = { free: 'For an intimate gathering', plus: 'For most celebrations and gatherings', pro: 'For large events with a team at the door' }
const featureList = plan => [
  `Up to ${plan.guests} invited guests`,
  'Personal invitation links and RSVP',
  'Schedule, FAQ, wish wall and gift details',
  'Manual WhatsApp invites and reminders',
  'Guest CSV import and export',
  plan.galleryPhotos ? `Photo gallery (${plan.galleryPhotos} photos)` : null,
  plan.checkIn ? 'QR entry passes and check-in mode: scan, search guests, check in by hand and undo' : null,
  plan.checkIn ? 'Usher PIN access with QR scanning' : null,
  plan.staffCheckIn ? 'Advanced usher guest search' : null,
  plan.seating ? 'Seating chart' : null,
].filter(Boolean)
// Paystack may add its processing fee for the customer; the final amount is set on its checkout page.
const FEE_NOTE = 'Paystack may add a processing fee to this price. You will see the final amount on Paystack’s checkout before you pay.'
const people = count => `${count} guest${count === 1 ? '' : 's'}`
const usageLine = usage => `${people(usage.guests)} across ${usage.invitations} invitation${usage.invitations === 1 ? '' : 's'}`
const STATUS_LABEL = { initialized: 'Not completed', pending: 'Processing', success: 'Paid', duplicate: 'Under review', failed: 'Failed', refunded: 'Refunded' }
const RESULT_COPY = {
  success: ['lucide:badge-check', 'Your plan is active', 'Payment confirmed by Paystack. This event can now be published.'],
  pending: ['lucide:hourglass', 'Payment still processing', 'Paystack has not confirmed this payment yet. This can take a minute. Nothing is activated until it is confirmed.'],
  initialized: ['lucide:hourglass', 'Waiting for payment', 'We have not received a confirmed payment for this checkout yet.'],
  failed: ['lucide:circle-x', 'Payment not completed', 'Paystack reported that this payment did not go through. Nothing was activated. You can try again.'],
  rejected: ['lucide:shield-alert', 'Payment could not be applied', 'This payment did not match the checkout we created, so nothing was activated. Contact support with the reference below if you were charged.'],
  duplicate: ['lucide:info', 'This payment was not needed', 'This event’s plan had already changed when this payment arrived, so it was not applied again. It has been recorded for review and you will not be charged twice for the same plan.'],
  refunded: ['lucide:undo-2', 'Payment refunded', 'This payment was refunded.'],
}

export default function EventPlanPage({ id, dashboard, onActivated }) {
  const isCurrent = useEventScope()
  const [params, setParams] = useSearchParams()
  const reference = params.get('reference') || params.get('trxref')
  const [overview, setOverview] = useState(null)
  const [error, setError] = useState('')
  // Checkout is started from lower on the page; bring any error into view so it is not missed.
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState('')
  const [publishState, setPublishState] = useState('')
  const verifying = useRef(false)
  const autoVerified = useRef('')
  // The parent passes a new callback each render; keep the latest without re-triggering effects.
  const activated = useRef(onActivated)
  useEffect(() => { activated.current = onActivated }, [onActivated])
  const load = useCallback(async () => {
    try { const response = await api.get(`/events/${id}/plan`); if (isCurrent()) { setOverview(response.data); setError('') } }
    catch (err) { if (isCurrent()) setError(err.response?.data?.message || 'Could not load plans for this event.') }
  }, [id, isCurrent])
  useErrorToast(error, { title: overview ? 'Plan action failed' : 'Could not load plans', retry: overview ? undefined : load })
  const check = useCallback(async ref => {
    if (verifying.current) return
    verifying.current = true; setBusy('verify'); setError('')
    try {
      const response = await api.post(`/events/${id}/payments/${encodeURIComponent(ref)}/verify`)
      if (!isCurrent()) return
      setResult({ ...response.data.purchase, reference: ref })
      if (response.data.plan) activated.current?.()
      await load()
    } catch (err) { if (isCurrent()) setError(err.response?.data?.message || 'Could not confirm this payment yet. Please check again.') }
    finally { verifying.current = false; if (isCurrent()) setBusy('') }
  }, [id, isCurrent, load])
  useEffect(() => { load() }, [load])
  // Verify the returning checkout once; later checks are explicit (Check again).
  useEffect(() => { if (reference && autoVerified.current !== reference) { autoVerified.current = reference; check(reference) } }, [reference, check])
  async function startCheckout(tier) {
    setBusy(tier); setError('')
    try {
      const response = await api.post(`/events/${id}/payments`, { tier })
      if (!isCurrent()) return
      // Leave for Paystack's hosted checkout; the callback returns to this page.
      window.location.assign(response.data.authorizationUrl)
    } catch (err) { if (isCurrent()) { setError(err.response?.data?.message || 'Could not start checkout. Nothing has been charged.'); setBusy('') } }
  }
  async function publish() {
    setPublishState('busy'); setError('')
    try {
      const { settings, event } = dashboard
      await api.put(`/events/${id}/invitation`, { revision: event.revision, template: settings.template, accent: settings.accent, message: settings.message, rsvpDeadline: settings.rsvpDeadline, published: true })
      if (isCurrent()) { setPublishState('done'); activated.current?.(); await load() }
    } catch (err) { if (isCurrent()) { setPublishState(''); setError(err.response?.data?.message || 'Could not publish. Please retry.') } }
  }
  if (!overview) return error ? <LoadFailed title="Plans did not load" retry={load} /> : <div className="event-panel event-skeleton" role="status" aria-label="Loading plans"><span /><span /><span /></div>
  const { plan, plans, usage } = overview
  const recommended = plans.find(item => item.guests >= usage.guests)?.tier
  const outcome = result && RESULT_COPY[result.status]
  return <div className="event-plan">
    {busy === 'verify' && <p role="status" className="event-notice event-plan-verifying"><Icon icon="lucide:loader-circle" aria-hidden="true" />Confirming your payment with Paystack…</p>}
    {outcome && busy !== 'verify' && <section className={`event-panel event-plan-result is-${result.status}`} aria-live="polite">
      <span className="event-icon" aria-hidden="true"><Icon icon={outcome[0]} /></span>
      <div><h2>{outcome[1]}</h2><p className="event-muted">{outcome[2]}</p><p className="event-plan-reference">{result.label} · {naira(result.amountNgn)} · Reference {result.reference}</p>
        <div className="event-plan-result-actions">{['pending', 'initialized'].includes(result.status) && <button type="button" onClick={() => check(result.reference)}>Check again</button>}
          <button type="button" onClick={() => { setResult(null); setParams({}, { replace: true }) }}>Dismiss</button></div></div>
    </section>}

    {plan ? <ActivePlan plan={plan} usage={usage} overview={overview} id={id} publish={publish} publishState={publishState} busy={busy} startCheckout={startCheckout} />
      : <>
        <section className="event-plan-intro">
          <p className="event-eyebrow">Free to prepare · pay to publish</p>
          <h2>Choose the plan for this event</h2>
          <p className="event-muted">Everything you have set up stays as it is. One payment activates this event only; plans from another wedding or event do not carry over. Prices are in Naira and charged once through Paystack.</p>
          <p className="event-plan-usage"><Icon icon="lucide:users" aria-hidden="true" />{usageLine(usage)} prepared</p>
          <p className="event-muted event-plan-count-note">Plans count every invited person, including the extra guests each invitation allows.</p>
        </section>
        {!overview.checkoutConfigured && <p className="event-notice">Checkout is not configured on this server, so plans cannot be bought here.</p>}
        <ul className="event-plan-grid">{plans.map(item => {
          const tooSmall = usage.guests > item.guests
          return <li key={item.tier} className={`event-plan-card${item.tier === recommended ? ' is-recommended' : ''}`}>
            {item.tier === recommended && <span className="event-plan-badge">Fits your guest list</span>}
            <h3>{item.label}</h3><p className="event-muted">{PLAN_COPY[item.tier]}</p>
            <p className="event-plan-price"><strong>{naira(item.priceNgn)}</strong><span>one-time, this event</span></p>
            <ul className="event-plan-features">{featureList(item).map(feature => <li key={feature}><UiGlyph name="check" />{feature}</li>)}</ul>
            {tooSmall && <p className="event-plan-warning">You have invited {people(usage.guests)}; {item.label} covers {item.guests}.</p>}
            <button type="button" className={item.tier === recommended ? 'event-primary' : 'event-secondary'} disabled={Boolean(busy) || tooSmall || !overview.checkoutConfigured} onClick={() => startCheckout(item.tier)} aria-label={`Continue to checkout for ${item.label}, ${naira(item.priceNgn)}`}>
              {busy === item.tier ? 'Opening secure checkout…' : `Choose ${item.label}`}</button>
          </li>
        })}</ul>
        <p className="event-footnote event-plan-fee"><Icon icon="lucide:receipt" aria-hidden="true" /> {FEE_NOTE}</p>
        <p className="event-footnote"><Icon icon="lucide:lock" aria-hidden="true" /> You will finish payment on Paystack’s secure page and come back here. Your plan activates only after Paystack confirms the payment to VowLink.</p>
      </>}

    {overview.purchases.length > 0 && <section className="event-panel event-plan-history"><h2>Payments for this event</h2>
      <ul>{overview.purchases.map(purchase => <li key={purchase.reference}><span>{purchase.label} · {naira(purchase.amountNgn)}</span><span className={`event-plan-status is-${purchase.status}`}>{STATUS_LABEL[purchase.status] || 'Not applied'}</span>
        <small>{new Date(purchase.createdAt).toLocaleString()}</small>{['initialized', 'pending'].includes(purchase.status) && <button type="button" onClick={() => check(purchase.reference)} disabled={Boolean(busy)}>Check status</button>}</li>)}</ul></section>}
  </div>
}

function ActivePlan({ plan, usage, overview, id, publish, publishState, busy, startCheckout }) {
  const percent = Math.min(100, Math.round((usage.guests / plan.guests) * 100))
  const over = usage.guests > plan.guests
  const published = overview.published || publishState === 'done'
  return <>
    <section className="event-panel event-plan-active">
      <div><p className="event-eyebrow">Active plan</p><h2>{plan.label}</h2><p className="event-muted">Activated {new Date(plan.activatedAt).toLocaleDateString(undefined, { dateStyle: 'long' })} for this event.</p></div>
      <div className="event-plan-meter"><p><strong>{usage.guests}</strong> of {plan.guests} guests · {usage.invitations} invitation{usage.invitations === 1 ? '' : 's'}</p><div className="event-plan-bar" role="progressbar" aria-valuemin="0" aria-valuemax={plan.guests} aria-valuenow={Math.min(usage.guests, plan.guests)} aria-label="Invited guests counted against your plan"><span style={{ width: `${percent}%` }} /></div></div>
      {over && <p className="event-plan-warning">You have invited {people(usage.guests)}, more than {plan.label} covers. Your guest list is kept; upgrade or reduce party sizes before adding guests or publishing.</p>}
      <ul className="event-plan-features">{featureList(plan).map(feature => <li key={feature}><UiGlyph name="check" />{feature}</li>)}</ul>
    </section>
    <Upgrades overview={overview} usage={usage} busy={busy} startCheckout={startCheckout} />
    <ol className="event-plan-steps">
      <li className="is-done"><span><UiGlyph name="check" /></span><div><h3>Plan active</h3><p className="event-muted">{plan.label} is active for this event.</p></div></li>
      <li className={published ? 'is-done' : 'is-current'}><span>{published ? <UiGlyph name="check" /> : 2}</span><div><h3>Publish your invitation</h3>
        {published ? <p className="event-muted">Guest links are live. Unpublish any time from the Invitation tab.</p>
          : !overview.publicationEnabled ? <p className="event-muted">Publishing is switched off on this server while new events are prepared for launch. Your plan is saved.</p>
            : <><p className="event-muted">Guests can open their personal links and RSVP once you publish.</p><button type="button" className="event-primary" disabled={publishState === 'busy'} onClick={publish}><Icon icon="lucide:send" aria-hidden="true" />{publishState === 'busy' ? 'Publishing…' : 'Publish invitation'}</button></>}</div></li>
      <li className={published ? 'is-current' : ''}><span>3</span><div><h3>Share with guests</h3><p className="event-muted">Copy each guest’s link or open WhatsApp from the guest list.</p>{published && <Link className="event-secondary" to={`/events/${id}/guests`}><Icon icon="lucide:share-2" aria-hidden="true" />Go to guest links</Link>}</div></li>
    </ol>
  </>
}

// Upgrading pays only the difference between current plan prices. There are no downgrades.
function Upgrades({ overview, usage, busy, startCheckout }) {
  if (overview.upgradeNeedsSupport) return <section className="event-panel event-plan-upgrades"><h2>Need a bigger plan?</h2>
    <p className="event-muted">This event’s plan was bought at earlier prices, so upgrades are arranged by VowLink support. Contact support and quote this event.</p></section>
  if (!overview.upgrades?.length) return null
  return <section className="event-panel event-plan-upgrades" aria-labelledby="event-plan-upgrades-title">
    <h2 id="event-plan-upgrades-title">Upgrade this event</h2>
    <p className="event-muted">Pay only the difference from your current plan. Your guests, RSVPs and settings stay exactly as they are.</p>
    <ul className="event-plan-upgrade-list">{overview.upgrades.map(item => <li key={item.tier}>
      <div><h3>{item.label}</h3><p className="event-muted">Up to {item.guests} invited guests{usage.guests > item.guests ? ` · you have ${usage.guests}` : ''}</p></div>
      <button type="button" className="event-secondary" disabled={Boolean(busy) || !overview.checkoutConfigured || usage.guests > item.guests} onClick={() => startCheckout(item.tier)} aria-label={`Upgrade to ${item.label} for ${naira(item.priceNgn)}`}>
        {busy === item.tier ? 'Opening secure checkout…' : `Upgrade for ${naira(item.priceNgn)}`}</button>
    </li>)}</ul>
    <p className="event-footnote event-plan-fee"><Icon icon="lucide:receipt" aria-hidden="true" /> {FEE_NOTE}</p>
  </section>
}
