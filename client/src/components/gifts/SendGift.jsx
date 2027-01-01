import { useEffect, useId, useRef, useState } from 'react'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import { giftBreakdown, formatNaira, MIN_GIFT_NGN, MAX_GIFT_NGN } from '../../utils/giftFees'
import './gifts.css'

// Guest "Send a gift" flow for the original wedding page and the new event pages.
// The guest chooses an amount and sees Gift / Service fee / Total before going to
// Paystack checkout. The server sets every amount; this screen only shows the estimate.
const PRESETS = [5000, 10000, 20000, 50000]
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function SendGift({ target, offer, recipient = 'the couple' }) {
  const [open, setOpen] = useState(false)
  const min = offer?.minNgn || MIN_GIFT_NGN, max = offer?.maxNgn || MAX_GIFT_NGN
  const [values, setValues] = useState({ amount: '', guestName: '', guestEmail: '', message: '', hideName: false })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [touched, setTouched] = useState(false)
  const amountRef = useRef(null)
  const ids = useId()
  useEffect(() => { if (open) amountRef.current?.focus() }, [open])
  const breakdown = giftBreakdown(values.amount, { min, max, feePercent: offer?.feePercent })
  const amountText = String(values.amount).trim()
  const amountError = !amountText ? 'Enter an amount.' : !/^\d+$/.test(amountText) ? 'Enter a whole amount in naira.' : Number(amountText) < min ? `The smallest gift is ${formatNaira(min)}.` : Number(amountText) > max ? `The largest online gift is ${formatNaira(max)}.` : ''
  const change = patch => { setError(''); setValues(current => ({ ...current, ...patch })) }

  async function submit(event) {
    event.preventDefault()
    setTouched(true)
    if (amountError || !values.guestName.trim() || !EMAIL.test(values.guestEmail.trim())) return
    setBusy(true); setError('')
    try {
      const path = target.kind === 'event' ? `/gifts/event/${encodeURIComponent(target.token)}` : `/gifts/wedding/${encodeURIComponent(target.token)}`
      const response = await api.post(path, { amount: Number(amountText), guestName: values.guestName.trim(), guestEmail: values.guestEmail.trim(), message: values.message.trim(), hideName: values.hideName }, { skipAuth: true })
      if (!/^https:\/\/checkout\.paystack\.com\//.test(response.data.authorizationUrl || '') && !/^http:\/\/(127\.0\.0\.1|localhost):\d+\/qa-paystack\//.test(response.data.authorizationUrl || '')) throw new Error('Unexpected checkout address')
      window.location.assign(response.data.authorizationUrl)
    } catch (err) {
      setError(err.response?.data?.message || 'We could not start checkout. Nothing has been charged. Please try again.')
      setBusy(false)
    }
  }

  if (!open) return <div className="vl-gift">
    <button type="button" className="vl-gift-start" onClick={() => setOpen(true)}><Icon icon="lucide:gift" aria-hidden="true" />Send a gift</button>
    <p className="vl-gift-small">Pay by card or bank transfer through Paystack. {recipient === 'the couple' ? 'The couple receives' : `${recipient} receives`} the full gift.</p>
  </div>

  return <form className="vl-gift vl-gift-form" onSubmit={submit} noValidate aria-labelledby={`${ids}-title`}>
    <div className="vl-gift-head"><h3 id={`${ids}-title`}>Send a gift</h3><button type="button" className="vl-gift-close" onClick={() => setOpen(false)} disabled={busy}>Cancel</button></div>
    <fieldset disabled={busy}>
      <label htmlFor={`${ids}-amount`}>Gift amount</label>
      <div className="vl-gift-presets" role="group" aria-label="Suggested amounts">{PRESETS.filter(value => value >= min && value <= max).map(value =>
        <button type="button" key={value} aria-pressed={amountText === String(value)} onClick={() => change({ amount: String(value) })}>{formatNaira(value)}</button>)}</div>
      <div className="vl-gift-amount"><span aria-hidden="true">₦</span><input id={`${ids}-amount`} ref={amountRef} inputMode="numeric" autoComplete="off" placeholder={String(min)} value={values.amount}
        onChange={event => change({ amount: event.target.value.replace(/[,\s₦]/g, '') })} aria-invalid={touched && Boolean(amountError)} aria-describedby={`${ids}-amount-help`} /></div>
      <p id={`${ids}-amount-help`} className={touched && amountError ? 'vl-gift-error-text' : 'vl-gift-small'}>{touched && amountError ? amountError : `From ${formatNaira(min)}, in whole naira.`}</p>

      <label htmlFor={`${ids}-name`}>Your name</label>
      <input id={`${ids}-name`} autoComplete="name" maxLength={120} value={values.guestName} onChange={event => change({ guestName: event.target.value })} aria-invalid={touched && !values.guestName.trim()} />
      {touched && !values.guestName.trim() && <p className="vl-gift-error-text">Enter your name.</p>}
      <label htmlFor={`${ids}-email`}>Email, for your Paystack receipt</label>
      <input id={`${ids}-email`} type="email" autoComplete="email" maxLength={254} value={values.guestEmail} onChange={event => change({ guestEmail: event.target.value })} aria-invalid={touched && !EMAIL.test(values.guestEmail.trim())} />
      {touched && !EMAIL.test(values.guestEmail.trim()) && <p className="vl-gift-error-text">Enter your email address.</p>}
      <label htmlFor={`${ids}-message`}>Message <span className="vl-gift-optional">(optional)</span></label>
      <textarea id={`${ids}-message`} rows={3} maxLength={500} value={values.message} onChange={event => change({ message: event.target.value })} />
      <label className="vl-gift-check"><input type="checkbox" checked={values.hideName} onChange={event => change({ hideName: event.target.checked })} />Hide my name from other guests</label>

      <dl className="vl-gift-breakdown" aria-live="polite">
        <div><dt>Gift</dt><dd>{breakdown ? formatNaira(breakdown.giftNgn) : '—'}</dd></div>
        <div><dt>Service fee</dt><dd>{breakdown ? formatNaira(breakdown.serviceFeeNgn, { decimals: 2 }) : '—'}</dd></div>
        <div className="vl-gift-total"><dt>Total</dt><dd>{breakdown ? formatNaira(breakdown.totalNgn, { decimals: 2 }) : '—'}</dd></div>
      </dl>
      {breakdown && <p className="vl-gift-receives"><Icon icon="lucide:heart-handshake" aria-hidden="true" />{recipient === 'the couple' ? 'The couple receives' : `${recipient} receives`} the full {formatNaira(breakdown.giftNgn)}.</p>}
      <p className="vl-gift-small">The service fee covers VowLink and Paystack’s card and transfer charges.</p>
      <p className="vl-gift-small">Gifts can’t be refunded, except when the payment itself went wrong, such as a double charge or a wrong amount.</p>

      <details className="vl-gift-transfer">
        <summary>Paying by bank transfer?</summary>
        <p>Choose <b>Transfer</b> at checkout. Paystack shows a one-time account number for this gift only, and it expires after 30 minutes.</p>
        <p>Send the <b>exact total shown at checkout</b>, service fee included. Paystack returns a wrong amount or a late transfer automatically.</p>
        <p>The account name you see belongs to Paystack or VowLink, not the couple. That is expected: Paystack passes the gift on in full.</p>
      </details>
      {error && <p className="vl-gift-error" role="alert">{error}</p>}
      <button type="submit" className="vl-gift-pay">{busy ? 'Opening checkout…' : breakdown ? `Continue to pay ${formatNaira(breakdown.totalNgn, { decimals: 2 })}` : 'Continue to payment'}</button>
      <p className="vl-gift-small vl-gift-secure"><Icon icon="lucide:lock" aria-hidden="true" />Secure checkout by Paystack. VowLink never sees your card details.</p>
    </fieldset>
  </form>
}

// Shown on the guest page after Paystack sends the guest back (?gift=<reference>).
export function GiftReturnNotice() {
  // Paystack adds ?trxref=…&reference=… to the return address even when it already has a
  // query, so the reference is read from the whole query rather than from ?gift= alone.
  const [reference] = useState(() => /[?&](?:gift|reference|trxref)=(vowlink-gift-[0-9a-f-]{36})(?![0-9a-f-])/.exec(window.location.search)?.[1] || null)
  const [state, setState] = useState(reference ? { status: 'checking' } : null)
  useEffect(() => {
    if (!state) return undefined
    let stopped = false, tries = 0, timer
    const check = async () => {
      tries += 1
      try {
        const { data } = await api.get(`/gifts/status/${encodeURIComponent(reference)}`, { skipAuth: true })
        if (stopped) return
        setState(data)
        if ((data.status === 'pending' || data.status === 'checking') && tries < 6) timer = setTimeout(check, 3000)
      } catch { if (!stopped && tries < 3) timer = setTimeout(check, 3000); else if (!stopped) setState({ status: 'unknown' }) }
    }
    check()
    return () => { stopped = true; clearTimeout(timer) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reference])
  if (!state) return null
  const close = () => { const url = new URL(window.location.href); url.searchParams.delete('gift'); url.searchParams.delete('trxref'); url.searchParams.delete('reference'); window.history.replaceState(null, '', url); setState(null) }
  const copy = {
    paid: ['lucide:party-popper', 'Thank you! Your gift was received.', `Your gift of ${formatNaira(state.giftNgn || 0)} is on its way to the couple. Paystack has emailed your receipt.`],
    pending: ['lucide:hourglass', 'Your payment is being confirmed.', 'This can take a few minutes for bank transfers. You can close this page; Paystack will email your receipt.'],
    checking: ['lucide:hourglass', 'Checking your payment…', 'We are confirming your gift with Paystack. If you were charged, nothing more is needed from you.'],
    failed: ['lucide:circle-x', 'The payment did not go through.', 'Nothing was charged. You can try again with another card or by bank transfer.'],
    refunded: ['lucide:undo-2', 'This gift was refunded.', 'Paystack has returned the payment.'],
    partly_refunded: ['lucide:undo-2', 'Part of this gift was refunded.', `Paystack has returned ${formatNaira(state.refundedNgn || 0)} of your payment.`],
    closed: ['lucide:info', 'This gift is not on the couple’s list.', 'Your payment went through, but the gift was not added. Please contact the couple or VowLink if you have a question.'],
    unknown: ['lucide:info', 'We could not check your gift right now.', 'If you were charged, Paystack has emailed your receipt and the gift will reach the couple.'],
  }[state.status] || ['lucide:info', 'Thank you.', '']
  return <div className={`vl-gift-return is-${state.status}`} role="status">
    <Icon icon={copy[0]} aria-hidden="true" />
    <div><strong>{copy[1]}</strong><p>{copy[2]}</p></div>
    <button type="button" onClick={close} aria-label="Close">×</button>
  </div>
}
