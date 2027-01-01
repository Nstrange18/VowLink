import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import AdminConsolePage from './AdminConsolePage'
import api from '../../utils/api'
import { toast } from '../../utils/toast'
import { notifyEventSessionChange } from '../../utils/eventSession'

vi.mock('../../utils/api', () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }))
vi.mock('@iconify/react', () => ({ Icon: () => null }))
vi.mock('../../utils/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }))

// Synthetic account answers shaped like GET /api/admin/users/:id.
const organizer = () => ({
  user: { id: 'u1', name: 'Synthetic Organizer', email: 'organizer-qa-1@example.test', accountMode: 'events', joinedAt: '2026-11-01T10:00:00.000Z', status: 'active', roles: [], platform: false, legacyWedding: null, whatsapp: { balance: 20, used: 3 } },
  vendor: null, events: [], payments: [], cases: [], audit: [], roleOptions: [],
})
let me
let detail
beforeEach(() => {
  vi.resetAllMocks()
  localStorage.setItem('token', 'admin-token'); localStorage.setItem('refreshToken', 'refresh')
  localStorage.setItem('user', JSON.stringify({ id: 'S', displayName: 'Synthetic Admin', email: 'vendor-admin-qa@example.test', role: 'admin', accountMode: 'events' }))
  notifyEventSessionChange()
  me = { email: 'support-qa@example.test', roles: [{ key: 'support', label: 'Support' }], permissions: ['users.read', 'events.read', 'vendors.read'] }
  detail = organizer()
  api.get.mockImplementation(async (path) => {
    if (path === '/admin/me') return { data: me }
    if (path === '/admin/users/u1') return { data: detail }
    throw new Error(`unexpected GET ${path}`)
  })
})
function mount(path) {
  const router = createMemoryRouter([
    { path: '/super-admin', element: <AdminConsolePage /> },
    { path: '/super-admin/:section', element: <AdminConsolePage /> },
    { path: '/super-admin/:section/:id', element: <AdminConsolePage /> },
    { path: '/admin/login', element: <p>Sign in page</p> },
    { path: '/events', element: <p>Your events</p> },
  ], { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

test('a customer account gets an "Admins only" page when the server refuses access', async () => {
  api.get.mockImplementation(async () => { const error = new Error('forbidden'); error.response = { status: 403, data: { code: 'ADMIN_ONLY' } }; throw error })
  mount('/super-admin')
  expect(await screen.findByRole('heading', { name: 'Admins only' })).toBeTruthy()
  expect(screen.queryByRole('navigation', { name: 'Admin navigation' })).toBeNull()
})

test('a support role only sees the areas its permissions allow', async () => {
  mount('/super-admin/payments')
  expect(await screen.findByText('Your admin role does not include this area.')).toBeTruthy()
  const nav = screen.getAllByRole('navigation', { name: 'Admin navigation' })[0]
  expect(nav.textContent).toContain('Users and organizers')
  expect(nav.textContent).not.toContain('Payments')
  expect(nav.textContent).not.toContain('Moderation')
  expect(nav.textContent).not.toContain('Original wedding admin')
  expect(api.get).not.toHaveBeenCalledWith('/admin/payments', expect.anything())
})

test.each([[3, 'Held gifts3'], [0, 'Held gifts']])('the Payments tabs and Gift commission show how many gifts are held (%i)', async (held, text) => {
  me = { email: 'money-qa@example.test', roles: [{ key: 'super_admin', label: 'Super Admin' }], permissions: ['payments.read'] }
  api.get.mockImplementation(async (path) => {
    if (path === '/admin/me') return { data: me }
    if (path === '/admin/gifts/held') return { data: { held } }
    if (path === '/admin/gifts') return { data: { enabled: true, mode: 'test', totals: { gifts: 0, giftsNgn: 0, commissionNgn: 0, paystackFeesNgn: 0, refundedNgn: 0 }, heldCount: held, byDay: [], byEvent: [], held: [], refunded: [] } }
    throw new Error(`unexpected GET ${path}`)
  })
  mount('/super-admin/payments?view=gifts')
  const tab = await screen.findByRole('button', { name: /Held gifts/ })
  await screen.findByText('No paid gifts in this range.')
  expect(screen.getByRole('link', { name: new RegExp(`Held for checking\\s*${held}`) }).getAttribute('href')).toBe('/super-admin/payments?view=held')
  await waitFor(() => expect(tab.textContent.replace(/\s/g, '')).toBe(text.replace(/\s/g, '')))
})

const heldGift = (extra = {}) => ({ reference: 'vowlink-gift-qa', status: 'held', kind: 'event', mode: 'test', ownerUserId: 'u1', ownerEmail: 'couple-qa@example.test', eventTitle: 'Synthetic wedding', giftNgn: 10000, paidNgn: 10761.43, coupleShareNgn: 10000, refundedNgn: 0, reason: 'The guest paid after online gifts were turned off.', paidAt: '2027-01-01T10:00:00.000Z', history: [], ...extra })
function heldPage(permissions) {
  me = { email: 'money-qa@example.test', roles: [{ key: 'finance', label: 'Finance' }], permissions }
  let review = { heldCount: 1, held: [heldGift()], resolved: [] }
  api.get.mockImplementation(async (path) => {
    if (path === '/admin/me') return { data: me }
    if (path === '/admin/gifts/held') return { data: { held: review.heldCount } }
    if (path === '/admin/gifts/review') return { data: review }
    throw new Error(`unexpected GET ${path}`)
  })
  mount('/super-admin/payments?view=held')
  return next => { review = next }
}

test('closing a held gift needs a reason, says no money moves, and shows who decided', async () => {
  const user = userEvent.setup()
  const setReview = heldPage(['payments.read', 'payments.review'])
  expect(await screen.findByText(/Nothing on this page moves money/)).toBeTruthy()
  expect(screen.getByText(/The guest paid after online gifts were turned off/)).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Close' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(dialog.textContent).toMatch(/No money moves: the guest is not refunded/)
  const confirm = [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Close')
  expect(confirm.disabled).toBe(true)
  await user.type(dialog.querySelector('textarea'), 'Duplicate gift')
  api.post.mockImplementation(async () => {
    setReview({ heldCount: 0, held: [], resolved: [heldGift({ status: 'closed', history: [{ at: '2027-01-02T10:00:00.000Z', by: 'money-qa@example.test', action: 'close', reason: 'Duplicate gift' }] })] })
    return { data: { held: 0 } }
  })
  await user.click(confirm)
  expect(api.post).toHaveBeenCalledWith('/admin/gifts/vowlink-gift-qa/resolve', { action: 'close', reason: 'Duplicate gift' })
  expect(await screen.findByText('No gifts are held.')).toBeTruthy()
  expect(screen.getByText('“Duplicate gift”')).toBeTruthy()
  expect(screen.getByText(/money-qa@example.test/, { selector: '.sa-timeline p' })).toBeTruthy()
})

test('approving asks first, needs no note, and a refusal from Paystack is shown', async () => {
  const user = userEvent.setup()
  heldPage(['payments.read', 'payments.review'])
  await user.click(await screen.findByRole('button', { name: 'Approve' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(dialog.textContent).toMatch(/checks the payment with Paystack again/)
  expect(api.post).not.toHaveBeenCalled()
  api.post.mockRejectedValue({ response: { data: { message: 'Paystack does not confirm this gift.' } } })
  await user.click([...dialog.querySelectorAll('button')].find(button => button.textContent === 'Approve'))
  expect(api.post).toHaveBeenCalledWith('/admin/gifts/vowlink-gift-qa/resolve', { action: 'approve', reason: '' })
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Not saved', { description: 'Paystack does not confirm this gift.' }))
})

test('payout accounts to verify: what to check, where to verify, and a refresh from Paystack', async () => {
  const user = userEvent.setup()
  me = { email: 'money-qa@example.test', roles: [{ key: 'finance', label: 'Finance' }], permissions: ['payments.read', 'payments.review'] }
  const item = { id: 'p1', subaccountCode: 'ACCT_qa1', mode: 'test', ownerUserId: 'u1', ownerEmail: 'couple-qa@example.test', ownerName: 'Ada & Tobi', events: ['Synthetic wedding'], bankName: 'Zenith Bank', last4: '0000', changed: true, at: '2027-01-01T10:00:00.000Z', checkedAt: null }
  api.get.mockImplementation(async (path) => {
    if (path === '/admin/me') return { data: me }
    if (path === '/admin/gifts/held') return { data: { held: 0, payoutAccounts: 1 } }
    if (path === '/admin/gifts/payout-accounts') return { data: { total: 1, accounts: [item] } }
    throw new Error(`unexpected GET ${path}`)
  })
  mount('/super-admin/payments?view=payouts')
  expect(await screen.findByText('Zenith Bank, ending 0000')).toBeTruthy()
  expect(screen.getByText('Changed')).toBeTruthy()
  expect(screen.getByText('Synthetic wedding')).toBeTruthy()
  expect(screen.getByRole('link', { name: /Subaccounts in the Paystack dashboard/ }).getAttribute('href')).toBe('https://dashboard.paystack.com/#/subaccounts')
  await waitFor(() => expect(screen.getByRole('button', { name: /^Payout accounts/ }).textContent).toBe('Payout accounts1'))
  api.post.mockResolvedValue({ data: { result: { checked: 1, verified: 1, failed: 0 }, total: 0, accounts: [] } })
  await user.click(screen.getByRole('button', { name: 'Refresh from Paystack' }))
  expect(api.post).toHaveBeenCalledWith('/admin/gifts/payout-accounts/refresh')
  expect(await screen.findByText('Every payout account is verified.')).toBeTruthy()
  expect(screen.getByRole('button', { name: /^Payout accounts/ }).textContent).toBe('Payout accounts')
})

test('a role that can only read payments sees held gifts without the buttons', async () => {
  heldPage(['payments.read'])
  expect(await screen.findByText('Your admin role can view held gifts but not decide on them.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Close' })).toBeNull()
})

test('a read-only role cannot see the suspend button', async () => {
  mount('/super-admin/users/u1')
  expect(await screen.findByRole('heading', { name: 'Synthetic Organizer' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Suspend account' })).toBeNull()
})

test('suspending an account needs a written reason and sends it for the audit log', async () => {
  const user = userEvent.setup()
  me = { email: 'vendor-admin-qa@example.test', roles: [{ key: 'super_admin', label: 'Super Admin' }], permissions: ['users.read', 'users.manage', 'moderation.manage'] }
  api.post.mockResolvedValue({ data: { ...organizer(), user: { ...organizer().user, status: 'suspended', statusReason: 'Repeated fake bookings', statusChangedAt: '2026-12-12T10:00:00.000Z' } } })
  mount('/super-admin/users/u1')
  await user.click(await screen.findByRole('button', { name: 'Suspend account' }))
  await screen.findByRole('alertdialog')
  const dialogConfirm = screen.getAllByRole('button', { name: 'Suspend account' }).find(button => button.closest('[role="alertdialog"]'))
  expect(dialogConfirm.disabled).toBe(true)
  await user.type(screen.getByLabelText(/Reason/), 'Repeated fake bookings')
  expect(dialogConfirm.disabled).toBe(false)
  await user.click(dialogConfirm)
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/users/u1/status', { state: 'suspended', reason: 'Repeated fake bookings' }))
  expect(await screen.findByRole('button', { name: 'Reactivate' })).toBeTruthy()
  expect(toast.success).toHaveBeenCalledWith('Account suspended')
})

test('cancelling the dialog changes nothing', async () => {
  const user = userEvent.setup()
  me = { email: 'vendor-admin-qa@example.test', roles: [{ key: 'super_admin', label: 'Super Admin' }], permissions: ['users.read', 'users.manage'] }
  mount('/super-admin/users/u1')
  await user.click(await screen.findByRole('button', { name: 'Suspend account' }))
  await user.click(await screen.findByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(api.post).not.toHaveBeenCalled()
})
