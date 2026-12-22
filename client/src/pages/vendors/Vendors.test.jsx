import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import VendorWorkspacePage from './VendorWorkspacePage'
import VendorMarketplacePage from './VendorMarketplacePage'
import VendorReviewPage from './VendorReviewPage'
import api from '../../utils/api'
import { toast } from '../../utils/toast'
import { notifyEventSessionChange } from '../../utils/eventSession'
import fixtures from '../../test/vendorFixtures.json'

vi.mock('../../utils/api', () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }))
vi.mock('@iconify/react', () => ({ Icon: () => null }))
vi.mock('../../utils/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }))

const DAY = 86400000
const copy = value => JSON.parse(JSON.stringify(value))
// Synthetic API answers captured from the local QA app (Lagos Lens Co.), with dates made relative to today.
function approvedProfile(listing) {
  const profile = copy(fixtures.me.profile)
  profile.listing = { live: false, state: 'none', trialAvailable: false, trialEndsAt: null, paidThrough: null, visibleUntil: null, pausedAt: null, daysLeft: 0, ...listing }
  return profile
}
let me
beforeEach(() => {
  vi.resetAllMocks()
  localStorage.setItem('token', 'owner-token'); localStorage.setItem('refreshToken', 'refresh')
  localStorage.setItem('user', JSON.stringify({ id: 'A', displayName: 'Synthetic Event Owner', email: 'journey-qa@example.test', role: 'user', accountMode: 'events' }))
  notifyEventSessionChange()
  me = copy(fixtures.me)
  api.get.mockImplementation(async (path) => {
    if (path === '/vendors/me') return { data: me }
    if (path === '/vendors/me/listing/payments') return { data: { payments: [], checkoutConfigured: true } }
    if (path === '/vendors/me/inquiries') return { data: copy(fixtures.inquiries) }
    if (path.startsWith('/marketplace/vendors?')) return { data: copy(fixtures.list) }
    if (path.startsWith('/marketplace/vendors/')) return { data: copy(fixtures.page) }
    if (path === '/vendor-admin/access') return { data: { ok: true } }
    if (path === '/vendor-admin/vendors') return { data: copy(fixtures.reviewList) }
    if (path.startsWith('/vendor-admin/vendors/')) return { data: copy(fixtures.detail) }
    throw new Error(`unexpected GET ${path}`)
  })
})
function mount(path) {
  const router = createMemoryRouter([
    { path: '/vendor', element: <VendorWorkspacePage /> },
    { path: '/vendor/:tab', element: <VendorWorkspacePage /> },
    { path: '/vendors', element: <VendorMarketplacePage /> },
    { path: '/vendors/:slug', element: <VendorMarketplacePage /> },
    { path: '/vendor-review', element: <VendorReviewPage /> },
    { path: '/admin/login', element: <p>Sign in page</p> },
  ], { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

test('signed-out visitors are sent to the normal sign-in, not a vendor login', async () => {
  localStorage.removeItem('token'); notifyEventSessionChange()
  mount('/vendor')
  expect(await screen.findByText('Sign in page')).toBeTruthy()
  expect(api.get).not.toHaveBeenCalled()
})

test('an organizer turns on the vendor workspace on the same account', async () => {
  const user = userEvent.setup()
  me = { activated: false, profile: null, unreadInquiries: 0, trialSlotsLeft: 49, catalog: fixtures.me.catalog }
  const draft = { ...copy(fixtures.me.profile), status: 'draft', businessName: 'Synthetic Event Owner' }
  api.post.mockResolvedValue({ data: { ...me, activated: true, profile: draft } })
  mount('/vendor')
  await screen.findByRole('heading', { name: 'Offer your services on VowLink' })
  expect(screen.getByText(/49 free listings left/)).toBeTruthy()
  expect(screen.getByLabelText('Business name').value).toBe('Synthetic Event Owner')
  await user.click(screen.getByRole('button', { name: 'Turn on vendor workspace' }))
  expect(api.post).toHaveBeenCalledWith('/vendors/me/activate', { businessName: 'Synthetic Event Owner' })
  expect(await screen.findByRole('heading', { level: 1, name: 'Synthetic Event Owner' })).toBeTruthy()
  expect(toast.success).toHaveBeenCalledWith('Vendor workspace ready', expect.anything())
})

test('the free trial starts only after the vendor confirms, and sends consent without payment details', async () => {
  const user = userEvent.setup()
  me.profile = approvedProfile({ trialAvailable: true })
  const listed = approvedProfile({ live: true, state: 'trial', trialEndsAt: new Date(Date.now() + 30 * DAY).toISOString(), visibleUntil: new Date(Date.now() + 30 * DAY).toISOString(), daysLeft: 30 })
  api.post.mockResolvedValue({ data: { profile: listed } })
  mount('/vendor/listing')
  await screen.findByRole('heading', { name: 'Free for 30 days' })
  await user.click(screen.getByRole('button', { name: 'Start free listing' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(within(dialog).getByText(/No card or payment details are taken/)).toBeTruthy()
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  expect(api.post).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Start free listing' }))
  await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Start free listing' }))
  expect(api.post).toHaveBeenCalledWith('/vendors/me/listing/trial', { consent: true })
  expect(await screen.findByRole('heading', { name: /^Listed until/ })).toBeTruthy()
  // More than 5 days left: a paid period cannot be bought yet.
  expect(screen.getByRole('button', { name: 'Add 30 days' }).disabled).toBe(true)
})

test('paying asks first and goes to Paystack only after confirmation', async () => {
  const user = userEvent.setup()
  me.profile = approvedProfile({ state: 'expired' })
  const assign = vi.fn()
  const location = vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, assign })
  api.post.mockResolvedValue({ data: { authorizationUrl: 'http://localhost:5300/qa-paystack/ref' } })
  mount('/vendor/listing')
  await user.click(await screen.findByRole('button', { name: 'Pay ₦3,000' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(within(dialog).getByText(/not a subscription and VowLink does not save your card/)).toBeTruthy()
  await user.click(within(dialog).getByRole('button', { name: 'Continue to Paystack' }))
  expect(api.post).toHaveBeenCalledWith('/vendors/me/listing/checkout', {})
  await waitFor(() => expect(assign).toHaveBeenCalledWith('http://localhost:5300/qa-paystack/ref'))
  location.mockRestore()
})

test('inquiries show the planner details and can be marked as read', async () => {
  const user = userEvent.setup()
  api.patch.mockResolvedValue({ data: {} })
  mount('/vendor/inquiries')
  expect(await screen.findByText('Bisi Adeyemi')).toBeTruthy()
  expect(screen.getByText(/Are you free on 2 May 2031/)).toBeTruthy()
  expect(screen.getByRole('link', { name: /bisi.planner@example.test/ }).getAttribute('href')).toContain('mailto:bisi.planner@example.test')
  await user.click(screen.getByRole('button', { name: 'Mark as read' }))
  expect(api.patch).toHaveBeenCalledWith(`/vendors/me/inquiries/${fixtures.inquiries.inquiries[0].id}`, { status: 'read' })
})

test('planners browse and search the marketplace without signing in', async () => {
  const user = userEvent.setup()
  localStorage.clear(); notifyEventSessionChange()
  const router = mount('/vendors')
  expect(await screen.findByText('Lagos Lens Co.')).toBeTruthy()
  expect(screen.getByText('Ada\'s Kitchen')).toBeTruthy()
  await user.type(screen.getByLabelText('Search vendors'), 'photography')
  await user.click(screen.getByRole('button', { name: 'Search' }))
  await waitFor(() => expect(router.state.location.search).toBe('?q=photography'))
  expect(api.get).toHaveBeenLastCalledWith('/marketplace/vendors?q=photography')
})

test('a planner sends an inquiry about a package; the hidden website field goes along empty', async () => {
  const user = userEvent.setup()
  localStorage.clear(); notifyEventSessionChange()
  api.post.mockResolvedValue({ data: { ok: true } })
  mount(`/vendors/${fixtures.page.vendor.slug}`)
  await screen.findByRole('heading', { level: 1, name: /Lagos Lens Co\./ })
  await user.click(screen.getByRole('button', { name: 'Ask about this package' }))
  // Asking about a package moves focus to the message box after a short scroll; let that land first.
  await waitFor(() => expect(document.activeElement.id).toBe('inquiry-message'))
  await user.type(screen.getByLabelText('Your name'), 'Bisi Adeyemi')
  await user.type(screen.getByLabelText('Email'), 'bisi.planner@example.test')
  await user.type(screen.getByLabelText('Message'), 'Are you free on 2 May 2031?')
  await user.click(screen.getByRole('button', { name: 'Send message' }))
  expect(api.post).toHaveBeenCalledWith(`/marketplace/vendors/${fixtures.page.vendor.slug}/inquiries`,
    expect.objectContaining({ name: 'Bisi Adeyemi', email: 'bisi.planner@example.test', packageName: 'Half day', website: '' }))
  expect(await screen.findByRole('heading', { name: 'Message sent' })).toBeTruthy()
})

test('vendor review is for Super Admins only', async () => {
  api.get.mockImplementation(async () => { const error = new Error('Forbidden'); error.response = { status: 403 }; throw error })
  mount('/vendor-review')
  expect(await screen.findByText('Super Admins only')).toBeTruthy()
})

test('a reviewer ticks a verification check and declining needs a note', async () => {
  const user = userEvent.setup()
  const detail = copy(fixtures.detail)
  detail.vendor.status = 'pending_review'
  detail.vendor.verification.checks = detail.vendor.verification.checks.map(check => ({ ...check, verified: false }))
  api.get.mockImplementation(async (path) => {
    if (path === '/vendor-admin/access') return { data: { ok: true } }
    if (path === '/vendor-admin/vendors') return { data: copy(fixtures.reviewList) }
    return { data: detail }
  })
  api.put.mockResolvedValue({ data: detail })
  api.post.mockResolvedValue({ data: { ...detail, vendor: { ...detail.vendor, status: 'approved' } } })
  mount('/vendor-review')
  await user.click(await screen.findByRole('button', { name: /Lagos Lens Co\./ }))
  const sheet = await screen.findByRole('dialog')
  const first = detail.vendor.verification.checks[0]
  await user.click(within(sheet).getByRole('button', { name: first.label }))
  expect(api.put).toHaveBeenCalledWith(`/vendor-admin/vendors/${fixtures.detail.vendor.id}/checks`, { verified: [first.key] })
  expect(within(sheet).getByRole('button', { name: 'Decline' }).disabled).toBe(true)
  await user.click(within(sheet).getByRole('button', { name: 'Approve' }))
  expect(api.post).toHaveBeenCalledWith(`/vendor-admin/vendors/${fixtures.detail.vendor.id}/decision`, { action: 'approve', note: '' })
  expect(toast.success).toHaveBeenCalledWith('Vendor approved')
})
