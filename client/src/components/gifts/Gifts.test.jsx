import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import SendGift, { GiftReturnNotice } from './SendGift'
import OnlineGiftsPanel from './OnlineGiftsPanel'
import { giftBreakdown, estimatePaystackFeeKobo } from '../../utils/giftFees'
import api from '../../utils/api'

vi.mock('../../utils/api', () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }))
vi.mock('@iconify/react', () => ({ Icon: () => null }))

const offer = { minNgn: 1000, maxNgn: 5000000, feePercent: 5 }
beforeEach(() => { vi.clearAllMocks() })
afterEach(() => { window.history.replaceState(null, '', '/') })

test('the breakdown matches what Paystack charged in the test-mode trial', () => {
  // ₦10,000 gift + ₦500 VowLink = ₦10,500 asked; Paystack checkout charged ₦10,761.43.
  expect(giftBreakdown('10000')).toEqual({ giftNgn: 10000, serviceFeeNgn: 761.43, totalNgn: 10761.43 })
  // ₦1,000 gift + ₦50 = ₦1,050 asked; checkout charged ₦1,065.99 (no ₦100 under ₦2,500).
  expect(giftBreakdown(1000)).toEqual({ giftNgn: 1000, serviceFeeNgn: 65.99, totalNgn: 1065.99 })
  expect(estimatePaystackFeeKobo(500_000_000)).toBe(200000) // Paystack's ₦2,000 cap
  for (const bad of ['999', '5000001', '10.5', 'abc', '', null]) expect(giftBreakdown(bad)).toBeNull()
})

test('a guest sees Gift / Service fee / Total and goes to Paystack checkout', async () => {
  const user = userEvent.setup()
  const assign = vi.fn()
  vi.stubGlobal('location', { ...window.location, assign })
  api.post.mockResolvedValue({ data: { authorizationUrl: 'https://checkout.paystack.com/abc123', reference: 'r' } })
  render(<SendGift target={{ kind: 'event', token: 'tok/1' }} offer={offer} />)
  await user.click(screen.getByRole('button', { name: 'Send a gift' }))
  await user.click(screen.getByRole('button', { name: 'Continue to payment' }))
  expect(screen.getByText('Enter an amount.')).toBeTruthy()
  expect(api.post).not.toHaveBeenCalled()

  await user.type(screen.getByLabelText('Gift amount'), '10,000')
  const breakdown = screen.getByText('Gift').closest('dl')
  expect(within(breakdown).getByText('₦10,000')).toBeTruthy()
  expect(within(breakdown).getByText('₦761.43')).toBeTruthy()
  expect(within(breakdown).getByText('₦10,761.43')).toBeTruthy()
  expect(screen.getByText(/The couple receives the full ₦10,000/)).toBeTruthy()
  expect(screen.getByText('Gifts can’t be refunded, except when the payment itself went wrong, such as a double charge or a wrong amount.')).toBeTruthy()
  expect(screen.getByText(/expires after 30 minutes/)).toBeTruthy()
  expect(screen.getByText(/not the couple/)).toBeTruthy()

  await user.type(screen.getByLabelText('Your name'), 'Ada Guest')
  await user.type(screen.getByLabelText(/^Email/), 'ada@example.com')
  await user.click(screen.getByLabelText('Hide my name from other guests'))
  await user.click(screen.getByRole('button', { name: 'Continue to pay ₦10,761.43' }))
  await waitFor(() => expect(assign).toHaveBeenCalledWith('https://checkout.paystack.com/abc123'))
  expect(api.post).toHaveBeenCalledWith('/gifts/event/tok%2F1', { amount: 10000, guestName: 'Ada Guest', guestEmail: 'ada@example.com', message: '', hideName: true }, { skipAuth: true })
  vi.unstubAllGlobals()
})

test('amounts outside the limits are refused before checkout, and odd checkout addresses are never opened', async () => {
  const user = userEvent.setup()
  const assign = vi.fn()
  vi.stubGlobal('location', { ...window.location, assign })
  api.post.mockResolvedValue({ data: { authorizationUrl: 'https://evil.example/pay' } })
  render(<SendGift target={{ kind: 'wedding', token: 'ada-and-tobi' }} offer={offer} />)
  await user.click(screen.getByRole('button', { name: 'Send a gift' }))
  await user.type(screen.getByLabelText('Gift amount'), '500')
  await user.type(screen.getByLabelText('Your name'), 'Ada')
  await user.type(screen.getByLabelText(/^Email/), 'ada@example.com')
  await user.click(screen.getByRole('button', { name: 'Continue to payment' }))
  expect(screen.getByText('The smallest gift is ₦1,000.')).toBeTruthy()
  expect(api.post).not.toHaveBeenCalled()
  await user.clear(screen.getByLabelText('Gift amount'))
  await user.type(screen.getByLabelText('Gift amount'), '5000')
  await user.click(screen.getByRole('button', { name: /Continue to pay/ }))
  expect((await screen.findByRole('alert')).textContent).toMatch(/could not start checkout/i)
  expect(api.post.mock.calls[0][0]).toBe('/gifts/wedding/ada-and-tobi')
  expect(assign).not.toHaveBeenCalled()
  vi.unstubAllGlobals()
})

test('after checkout the guest sees that the gift was received', async () => {
  const reference = 'vowlink-gift-12345678-1234-1234-1234-123456789abc'
  // As Paystack returns the guest: its own ?trxref= is added after the existing ?gift=.
  window.history.replaceState(null, '', `/event-invite/x?gift=${reference}?trxref=${reference}&reference=${reference}`)
  api.get.mockResolvedValue({ data: { status: 'paid', giftNgn: 20000 } })
  render(<GiftReturnNotice />)
  expect(await screen.findByText('Thank you! Your gift was received.')).toBeTruthy()
  expect(screen.getByText(/₦20,000 is on its way/)).toBeTruthy()
  expect(api.get).toHaveBeenCalledWith(`/gifts/status/${reference}`, { skipAuth: true })
})

const account = { configured: true, mode: 'test', accountName: 'TEST ACCOUNT NAME', bankName: 'Test Bank', last4: '0000' }
const giftList = { online: false, count: 1, totalNgn: 10000, payout: { last4: '0000' }, gifts: [{ id: 'g1', guestName: 'Ada Guest', hideName: true, message: 'Congratulations', amountNgn: 10000, status: 'paid', paidAt: '2026-12-20T10:00:00Z' }] }

test('the panel stays hidden while the server feature is off', async () => {
  api.get.mockImplementation(async path => ({ data: path === '/gifts/payout-account' ? { enabled: false, account: { configured: false } } : { gifts: [] } }))
  const { container } = render(<OnlineGiftsPanel scope={{ kind: 'wedding' }} />)
  await waitFor(() => expect(container.innerHTML).toBe(''))
})

test('the couple sets up the payout account, confirming the name Paystack found', async () => {
  const user = userEvent.setup()
  api.get.mockImplementation(async path => ({ data: path === '/gifts/payout-account' ? { enabled: true, feePercent: 5, account: { configured: false } }
    : path === '/gifts/banks' ? { banks: [{ code: '057', name: 'Zenith Bank' }] } : { ...giftList, count: 0, totalNgn: 0, gifts: [], payout: null } }))
  api.post.mockResolvedValue({ data: { bankName: 'Zenith Bank', accountName: 'TEST ACCOUNT NAME', last4: '0000' } })
  api.put.mockResolvedValue({ data: account })
  render(<OnlineGiftsPanel scope={{ kind: 'event', id: 'e1' }} />)
  expect(await screen.findByText('No online gifts yet. They appear here as soon as Paystack confirms them.')).toBeTruthy()
  expect(screen.getByRole('switch').disabled).toBe(true)
  await screen.findByRole('option', { name: 'Zenith Bank' })
  await user.selectOptions(screen.getByLabelText('Bank'), '057')
  await user.type(screen.getByLabelText('Account number'), '0000000000')
  await user.click(screen.getByRole('button', { name: 'Check account' }))
  expect(await screen.findByText('TEST ACCOUNT NAME')).toBeTruthy()
  const save = screen.getByRole('button', { name: 'Save payout account' })
  expect(save.disabled).toBe(true)
  await user.click(screen.getByLabelText(/This is our account/))
  await user.click(save)
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/gifts/payout-account', { bankCode: '057', accountNumber: '0000000000', confirmedName: 'TEST ACCOUNT NAME' }))
  expect(screen.queryByLabelText('Your VowLink password')).toBeNull()
})

test.each([[false, /Paystack is checking your payout account before it makes the first payout/, /settlement schedule/], [true, /settlement schedule/, /Paystack is checking your payout account/]])('the couple is told about payouts truthfully (account verified: %s)', async (verified, shown, hidden) => {
  api.get.mockImplementation(async path => ({ data: path === '/gifts/payout-account' ? { enabled: true, feePercent: 5, account: { ...account, verified } } : { ...giftList, online: true } }))
  render(<OnlineGiftsPanel scope={{ kind: 'wedding' }} />)
  expect(await screen.findByText(shown)).toBeTruthy()
  expect(screen.queryByText(hidden)).toBeNull()
})

test('a partly refunded gift shows what is left and what was refunded', async () => {
  const gift = giftList.gifts[0]
  api.get.mockImplementation(async path => ({ data: path === '/gifts/payout-account' ? { enabled: true, feePercent: 5, account: { configured: true, bankName: 'Zenith Bank', accountName: 'TEST ACCOUNT NAME', last4: '0000', mode: 'test' } }
    : { ...giftList, online: true, count: 1, totalNgn: 7000, gifts: [{ ...gift, status: 'partly_refunded', refundedNgn: 3000, leftNgn: 7000 }, { ...gift, id: 'g2', status: 'refunded' }] } }))
  render(<OnlineGiftsPanel scope={{ kind: 'event', id: 'E1' }} />)
  expect(await screen.findByText('Partly refunded: ₦3,000 of ₦10,000')).toBeTruthy()
  expect(screen.getAllByText('₦7,000')).toHaveLength(2) // the total and what is left of the gift
  expect(screen.getByText('Refunded')).toBeTruthy()
})

test('changing the account needs the password, and turning gifts off asks first', async () => {
  const user = userEvent.setup()
  const onOnlineChange = vi.fn()
  api.get.mockImplementation(async path => ({ data: path === '/gifts/payout-account' ? { enabled: true, feePercent: 5, account }
    : path === '/gifts/banks' ? { banks: [{ code: '057', name: 'Zenith Bank' }] } : { ...giftList, online: true } }))
  api.put.mockResolvedValue({ data: { online: false } })
  render(<OnlineGiftsPanel scope={{ kind: 'wedding' }} onOnlineChange={onOnlineChange} />)
  expect(await screen.findByText('Ada Guest')).toBeTruthy()
  expect(screen.getByText('Name hidden from guests')).toBeTruthy()
  expect(screen.getByText('“Congratulations”')).toBeTruthy()
  expect(screen.getByText('Test Bank · account ending 0000')).toBeTruthy()
  // Fees never come out of gifts, but a refund may (Paystack recovers it from VowLink first).
  expect(screen.getByText(/so fees are never taken from your gifts/)).toBeTruthy()
  expect(screen.getByText('If a gift is ever refunded, VowLink covers it first. If that is not enough, Paystack may recover it from your payouts. Refunds happen only when a payment went wrong, such as a double charge or a wrong amount.')).toBeTruthy()

  await user.click(screen.getByRole('switch'))
  expect(await screen.findByText('Turn off online gifts?')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Keep on' }))
  expect(api.put).not.toHaveBeenCalled()
  await user.click(screen.getByRole('switch'))
  await user.click(await screen.findByRole('button', { name: 'Turn off' }))
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/gifts/wedding/online', { enabled: false }))
  expect(onOnlineChange).toHaveBeenCalledWith(false)

  await user.click(screen.getByRole('button', { name: 'Change account' }))
  await screen.findByRole('option', { name: 'Zenith Bank' })
  api.post.mockResolvedValue({ data: { bankName: 'Zenith Bank', accountName: 'TEST ACCOUNT NAME', last4: '0000' } })
  await user.selectOptions(screen.getByLabelText('Bank'), '057')
  await user.type(screen.getByLabelText('Account number'), '0000000000')
  await user.click(screen.getByRole('button', { name: 'Check account' }))
  await user.click(await screen.findByLabelText(/This is our account/))
  expect(screen.getByRole('button', { name: 'Change payout account' }).disabled).toBe(true)
  await user.type(screen.getByLabelText('Your VowLink password'), 'test-password')
  expect(screen.getByRole('button', { name: 'Change payout account' }).disabled).toBe(false)
})
