import { useCallback, useEffect, useId, useState } from 'react'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import { formatNaira } from '../../utils/giftFees'
import { useConfirm } from '../ui/alert-dialog'
import './gifts.css'

// The couple's side of online gifts, used on the event dashboard and the original wedding
// dashboard: the payout account Paystack pays into, the switch for this page, and the gifts
// received. scope is { kind: 'event', id } or { kind: 'wedding' }.
const shortDate = value => value ? new Date(value).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' }) : ''

export default function OnlineGiftsPanel({ scope, onOnlineChange }) {
  const [overview, setOverview] = useState(null)
  const [gifts, setGifts] = useState(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirm, confirmElement] = useConfirm()
  const listPath = scope.kind === 'event' ? `/gifts/events/${scope.id}` : '/gifts/wedding'
  const load = useCallback(async () => {
    try {
      // The overview comes first: while the feature is off nothing else is asked for.
      const account = await api.get('/gifts/payout-account')
      if (!account.data.enabled) { setOverview(account.data); setError(''); return }
      const list = await api.get(listPath)
      setOverview(account.data); setGifts(list.data); setError('')
    } catch (err) {
      // Team members and planners signed in under the account do not manage payouts: no panel.
      if (err.response?.status === 403) { setOverview({ enabled: false }); return }
      setError(err.response?.data?.message || 'Could not load online gifts.')
    }
  }, [listPath])
  useEffect(() => { load() }, [load])

  if (error && !overview) return <section className="vl-gifts-panel"><p className="vl-gift-error" role="alert">{error}</p><button type="button" className="vl-gift-secondary" onClick={load}>Try again</button></section>
  if (overview && !overview.enabled) return null // feature switched off on this server: the panel is not shown at all
  if (!overview || !gifts) return <section className="vl-gifts-panel" aria-busy="true"><p className="vl-gift-small" role="status">Loading online gifts…</p></section>

  const account = overview.account
  async function setOnline(enabled) {
    if (!enabled && !await confirm({ title: 'Turn off online gifts?', description: 'Guests will no longer see Send a gift. If you saved bank details for transfers, they will show on your page again.', confirmLabel: 'Turn off', cancelLabel: 'Keep on' })) return
    setBusy(true); setError('')
    try {
      await api.put(scope.kind === 'event' ? `/gifts/events/${scope.id}/online` : '/gifts/wedding/online', { enabled })
      setGifts(current => ({ ...current, online: enabled })); onOnlineChange?.(enabled)
    } catch (err) { setError(err.response?.data?.message || 'Could not change online gifts. Please retry.') }
    finally { setBusy(false) }
  }

  return <section className="vl-gifts-panel" aria-labelledby="online-gifts-title">
    {confirmElement}
    <div className="vl-gifts-panel-head">
      <div><h2 id="online-gifts-title">Online gifts</h2>
        <p>Guests send cash gifts by card or bank transfer through Paystack. Paystack pays <b>the full gift</b> straight into your bank account. Guests pay a small service fee on top ({overview.feePercent}% for VowLink plus Paystack’s charge), so fees are never taken from your gifts.</p>
          <p className="vl-gift-small">If a gift is ever refunded, VowLink covers it first. If that is not enough, Paystack may recover it from your payouts. Refunds happen only when a payment went wrong, such as a double charge or a wrong amount.</p></div>
    </div>

    <div className="vl-gifts-block">
      <h3><Icon icon="lucide:landmark" aria-hidden="true" />Where gifts are paid</h3>
      {account.configured && !editing ? <div className="vl-payout-summary">
        <div><strong>{account.accountName}</strong><span>{account.bankName} · account ending {account.last4}</span>{account.mode === 'test' && <em className="vl-gift-test">Test mode</em>}</div>
        <button type="button" className="vl-gift-secondary" onClick={() => setEditing(true)}>Change account</button>
      </div> : <PayoutForm existing={account.configured} onCancel={account.configured ? () => setEditing(false) : null}
        onSaved={saved => { setOverview(current => ({ ...current, account: saved })); setEditing(false); load() }} />}
    </div>

    <div className="vl-gifts-block">
      <label className="vl-gift-switch">
        <input type="checkbox" role="switch" checked={Boolean(gifts.online)} disabled={busy || (!gifts.online && !account.configured)} onChange={event => setOnline(event.target.checked)} />
        <span><strong>Show Send a gift on {scope.kind === 'event' ? 'this event’s invitations' : 'your invitation'}</strong>
          <small>{!account.configured ? 'Add the bank account above first.' : gifts.online ? 'On. Your account number is hidden from guests, so every gift goes through checkout.' : 'Off. Guests see any bank details you saved for transfers.'}</small></span>
      </label>
      {error && <p className="vl-gift-error" role="alert">{error}</p>}
    </div>

    <div className="vl-gifts-block">
      <div className="vl-gifts-total"><h3><Icon icon="lucide:gift" aria-hidden="true" />Gifts received</h3><p><strong>{formatNaira(gifts.totalNgn)}</strong> from {gifts.count} {gifts.count === 1 ? 'gift' : 'gifts'}</p></div>
      {account.configured && !account.verified ? <p className="vl-gift-small">Gifts are being received. Paystack is checking your payout account before it makes the first payout.</p> : gifts.payout && <p className="vl-gift-small">Paystack pays these to your account ending {gifts.payout.last4} on its usual settlement schedule.</p>}
      {gifts.gifts.length === 0 ? <p className="vl-gifts-empty">No online gifts yet. They appear here as soon as Paystack confirms them.</p> :
        <ul className="vl-gifts-list">{gifts.gifts.map(gift => <li key={gift.id} className={gift.status === 'refunded' ? 'is-refunded' : ''}>
          <div><strong>{gift.guestName}</strong>{gift.hideName && <small className="vl-gift-tag">Name hidden from guests</small>}{gift.message && <p>“{gift.message}”</p>}</div>
          <div className="vl-gifts-amount"><strong>{formatNaira(gift.status === 'partly_refunded' ? gift.leftNgn : gift.amountNgn)}</strong>
            <small>{gift.status === 'refunded' ? 'Refunded' : gift.status === 'partly_refunded' ? `Partly refunded: ${formatNaira(gift.refundedNgn)} of ${formatNaira(gift.amountNgn)}` : shortDate(gift.paidAt)}</small></div>
        </li>)}</ul>}
    </div>
  </section>
}

function PayoutForm({ existing, onCancel, onSaved }) {
  const ids = useId()
  const [banks, setBanks] = useState(null)
  const [values, setValues] = useState({ bankCode: '', accountNumber: '', password: '' })
  const [checked, setChecked] = useState(null)
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    api.get('/gifts/banks').then(response => { if (active) setBanks(response.data.banks) }).catch(err => { if (active) setError(err.response?.data?.message || 'Could not load the list of banks.') })
    return () => { active = false }
  }, [])
  const change = patch => { setError(''); setChecked(null); setConfirmed(false); setValues(current => ({ ...current, ...patch })) }
  const number = values.accountNumber.replace(/\D/g, '')

  async function check(event) {
    event.preventDefault()
    if (!values.bankCode) return setError('Choose your bank.')
    if (number.length !== 10) return setError('Enter the 10-digit account number.')
    setBusy(true); setError('')
    try { setChecked((await api.post('/gifts/payout-account/check', { bankCode: values.bankCode, accountNumber: number })).data) }
    catch (err) { setError(err.response?.data?.message || 'We could not check that account. Please retry.') }
    finally { setBusy(false) }
  }
  async function save() {
    setBusy(true); setError('')
    try {
      const response = await api.put('/gifts/payout-account', { bankCode: values.bankCode, accountNumber: number, confirmedName: checked.accountName, ...(existing ? { password: values.password } : {}) })
      onSaved(response.data)
    } catch (err) {
      setError(err.response?.data?.message || 'We could not save this account. Nothing was changed.')
      if (err.response?.data?.code === 'ACCOUNT_NAME_CHANGED') { setChecked(null); setConfirmed(false) }
    } finally { setBusy(false) }
  }

  return <form className="vl-payout-form" onSubmit={check} noValidate>
    <fieldset disabled={busy}>
      <div className="vl-payout-grid">
        <div><label htmlFor={`${ids}-bank`}>Bank</label>
          <select id={`${ids}-bank`} value={values.bankCode} onChange={event => change({ bankCode: event.target.value })}>
            <option value="">{banks ? 'Choose your bank' : 'Loading banks…'}</option>
            {(banks || []).map(bank => <option key={bank.code} value={bank.code}>{bank.name}</option>)}
          </select></div>
        <div><label htmlFor={`${ids}-number`}>Account number</label>
          <input id={`${ids}-number`} inputMode="numeric" autoComplete="off" maxLength={13} placeholder="10 digits" value={values.accountNumber} onChange={event => change({ accountNumber: event.target.value })} /></div>
      </div>
      {!checked && <div className="vl-payout-actions"><button type="submit" className="vl-gift-primary">Check account</button>{onCancel && <button type="button" className="vl-gift-secondary" onClick={onCancel}>Cancel</button>}</div>}
      {checked && <div className="vl-payout-check">
        <p className="vl-gift-small">Paystack found this account:</p>
        <p className="vl-payout-name"><strong>{checked.accountName}</strong><span>{checked.bankName} · ending {checked.last4}</span></p>
        <label className="vl-gift-check"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />This is our account. Pay our gifts into it.</label>
        {existing && <><label htmlFor={`${ids}-password`}>Your VowLink password</label>
          <input id={`${ids}-password`} type="password" autoComplete="current-password" value={values.password} onChange={event => setValues(current => ({ ...current, password: event.target.value }))} />
          <p className="vl-gift-small">Needed to change where gifts are paid. We will email you about the change.</p></>}
        <div className="vl-payout-actions">
          <button type="button" className="vl-gift-primary" disabled={!confirmed || (existing && !values.password)} onClick={save}>{busy ? 'Saving…' : existing ? 'Change payout account' : 'Save payout account'}</button>
          <button type="button" className="vl-gift-secondary" onClick={() => { setChecked(null); setConfirmed(false) }}>Use a different account</button>
          {onCancel && <button type="button" className="vl-gift-secondary" onClick={onCancel}>Cancel</button>}
        </div>
      </div>}
      {error && <p className="vl-gift-error" role="alert">{error}</p>}
      <p className="vl-gift-small">Paystack checks the account name with your bank. Make sure it is yours: money paid to a wrong account cannot be recovered.</p>
    </fieldset>
  </form>
}
