import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import EventManagementPage from './EventManagementPage'
import api from '../../utils/api'

vi.mock('../../utils/api', () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }))
vi.mock('@iconify/react', () => ({ Icon: () => null }))

const event = { id: 'E1', type: 'birthday', setupState: 'ready', revision: 3, shared: { title: 'Tolu at 30', eventDate: '2031-09-12', timezone: 'Africa/Lagos', locationState: 'to_be_announced' }, birthday: { honoreeName: 'Tolu', organizerName: 'Bisi' } }
const settings = { template: 'floral', accent: '#96702e', message: 'Join us', published: false, rsvpDeadline: null }
const plans = [
  { tier: 'free', label: 'Classic', guests: 20, galleryPhotos: 0, checkIn: false, staffCheckIn: false, seating: false, priceNgn: 1500 },
  { tier: 'plus', label: 'Plus', guests: 100, galleryPhotos: 5, checkIn: true, staffCheckIn: false, seating: false, priceNgn: 2000 },
  { tier: 'pro', label: 'Pro', guests: 500, galleryPhotos: 15, checkIn: true, staffCheckIn: true, seating: true, priceNgn: 5000 },
]
const activePlan = { tier: 'plus', ...plans[1], activatedAt: '2030-01-01T12:00:00Z' }
let state
const locked = reason => ({ available: false, reason })
beforeEach(() => {
  vi.resetAllMocks()
  localStorage.setItem('token', 'owner-token'); localStorage.setItem('user', JSON.stringify({ id: 'A', role: 'user', accountMode: 'events' }))
  state = { plan: null, guests: 3, invitations: 2, published: false, purchases: [], upgrades: [], upgradeNeedsSupport: false }
  api.get.mockImplementation(async path => {
    if (path.endsWith('/plan')) return { data: { plans, pricingVersion: '2026-11-23-pro-5000', currency: 'NGN', plan: state.plan, usage: { guests: state.guests, invitations: state.invitations, galleryPhotos: 0 }, upgrades: state.upgrades, upgradeNeedsSupport: state.upgradeNeedsSupport, purchases: state.purchases, checkoutConfigured: true, publicationEnabled: true, published: state.published } }
    return { data: { event, settings: { ...settings, published: state.published }, publicationEnabled: true, plan: state.plan, guestLimit: state.plan ? state.plan.guests : 500,
      features: { gallery: locked(state.plan ? 'plan' : 'plan_required'), checkIn: locked('plan_required'), seating: locked('plan_required') }, counts: { invitations: state.guests, invited: 6, attending: 0, accepted: 0, declined: 0, awaiting: 3, checkedIn: 0, checkedInPeople: 0 } } }
  })
})
function mount(path) {
  const router = createMemoryRouter([
    { path: '/events/:id', element: <EventManagementPage /> },
    { path: '/events/:id/plan', element: <EventManagementPage view="plan" /> },
    { path: '/events/:id/guests', element: <EventManagementPage view="guests" /> },
    { path: '/events/:id/seating', element: <EventManagementPage view="seating" /> },
  ], { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

test('unpaid events compare server prices, recommend the plan that fits and hand off to Paystack checkout', async () => {
  const user = userEvent.setup()
  const assign = vi.fn()
  vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, assign, origin: 'http://localhost' })
  api.post.mockResolvedValue({ data: { reference: 'vowlink-event-x', authorizationUrl: 'https://checkout.paystack.com/abc' } })
  mount('/events/E1/plan')
  await screen.findByRole('heading', { name: 'Choose the plan for this event' })
  const cards = screen.getAllByRole('listitem').filter(item => item.classList.contains('event-plan-card'))
  expect(cards.map(card => within(card).getByRole('heading').textContent)).toEqual(['Classic', 'Plus', 'Pro'])
  expect(cards[2].textContent).toContain('₦5,000')
  expect(cards[0].textContent).toContain('Fits your guest list')
  expect(cards[1].textContent).toContain('Photo gallery (5 photos)')
  expect(cards[2].textContent).toContain('Seating chart')
  await user.click(within(cards[2]).getByRole('button', { name: /Continue to checkout for Pro/ }))
  await waitFor(() => expect(assign).toHaveBeenCalledWith('https://checkout.paystack.com/abc'))
  expect(api.post).toHaveBeenCalledWith('/events/E1/payments', { tier: 'pro' })
})

test('plans that cannot hold the prepared guest list are disabled with a reason', async () => {
  state.guests = 42
  mount('/events/E1/plan')
  await screen.findByRole('heading', { name: 'Choose the plan for this event' })
  expect(screen.getByRole('button', { name: /checkout for Classic/ }).disabled).toBe(true)
  expect(screen.getByText('You have invited 42 guests; Classic covers 20.')).toBeTruthy()
  expect(screen.getByText(/42 guests across 2 invitations/)).toBeTruthy()
  expect(screen.getByRole('button', { name: /checkout for Plus/ }).disabled).toBe(false)
})

test('returning from checkout verifies on the server and shows pending until Paystack confirms', async () => {
  const user = userEvent.setup()
  let confirmed = false
  api.post.mockImplementation(async () => {
    if (!confirmed) return { data: { purchase: { status: 'pending', label: 'Plus', amountNgn: 2000 }, plan: null } }
    state.plan = activePlan
    return { data: { purchase: { status: 'success', label: 'Plus', amountNgn: 2000 }, plan: activePlan } }
  })
  mount('/events/E1/plan?trxref=vowlink-event-r1&reference=vowlink-event-r1')
  expect(await screen.findByRole('heading', { name: 'Payment still processing' })).toBeTruthy()
  expect(screen.queryByText('Your plan is active')).toBeNull()
  expect(api.post).toHaveBeenCalledWith('/events/E1/payments/vowlink-event-r1/verify')
  confirmed = true
  await user.click(screen.getByRole('button', { name: 'Check again' }))
  expect(await screen.findByRole('heading', { name: 'Your plan is active' })).toBeTruthy()
  expect(await screen.findByRole('button', { name: 'Publish invitation' })).toBeTruthy()
})

test('failed payments say nothing was activated and keep the plans available', async () => {
  api.post.mockResolvedValue({ data: { purchase: { status: 'failed', label: 'Pro', amountNgn: 5000 }, plan: null } })
  mount('/events/E1/plan?reference=vowlink-event-r2')
  expect(await screen.findByRole('heading', { name: 'Payment not completed' })).toBeTruthy()
  expect(screen.getByText(/Nothing was activated/)).toBeTruthy()
  expect(screen.getByRole('heading', { name: 'Choose the plan for this event' })).toBeTruthy()
})

test('an active plan publishes with the saved invitation settings and then points to sharing', async () => {
  const user = userEvent.setup()
  state.plan = activePlan
  api.put.mockImplementation(async () => { state.published = true; return { data: {} } })
  mount('/events/E1/plan')
  await user.click(await screen.findByRole('button', { name: 'Publish invitation' }))
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/events/E1/invitation', { revision: 3, template: 'floral', accent: '#96702e', message: 'Join us', rsvpDeadline: null, published: true }))
  expect(await screen.findByRole('link', { name: 'Go to guest links' })).toBeTruthy()
  expect(screen.getByText('Guest links are live. Unpublish any time from the Invitation tab.')).toBeTruthy()
})

test('unpaid dashboard shows free preparation and links the plan step to plans', async () => {
  mount('/events/E1')
  expect(await screen.findByRole('heading', { name: 'Tolu at 30' })).toBeTruthy()
  expect(screen.getAllByText('Free preparation').length).toBeGreaterThan(0)
  expect(screen.getByRole('link', { name: 'Compare plans' }).getAttribute('href')).toBe('/events/E1/plan')
})

test('locked seating for an unpaid event names the plan that includes it', async () => {
  mount('/events/E1/seating')
  expect(await screen.findByRole('heading', { name: 'Seating chart is included in Pro' })).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Compare plans' })).toBeTruthy()
})

test('pricing discloses that Paystack may add a processing fee before payment', async () => {
  mount('/events/E1/plan')
  await screen.findByRole('heading', { name: 'Choose the plan for this event' })
  expect(screen.getByText(/Paystack may add a processing fee to this price/)).toBeTruthy()
  expect(screen.getByText(/final amount on Paystack’s checkout before you pay/)).toBeTruthy()
  expect(screen.getAllByText(/Up to 20 invited guests/).length).toBeGreaterThan(0)
})

test('an active plan offers upgrades for the price difference only, with the fee disclosure', async () => {
  const user = userEvent.setup()
  const assign = vi.fn()
  vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, assign, origin: 'http://localhost' })
  state.plan = { tier: 'free', ...plans[0], activatedAt: '2030-01-01T12:00:00Z' }
  state.upgrades = [{ ...plans[1], priceNgn: 500, amountKobo: 50000 }, { ...plans[2], priceNgn: 3500, amountKobo: 350000 }]
  state.purchases = [{ reference: 'vowlink-event-u1', label: 'Upgrade to Plus', amountNgn: 500, status: 'refunded', createdAt: '2030-01-02T12:00:00Z' }]
  api.post.mockResolvedValue({ data: { reference: 'vowlink-event-u2', authorizationUrl: 'https://checkout.paystack.com/up' } })
  mount('/events/E1/plan')
  const section = (await screen.findByRole('heading', { name: 'Upgrade this event' })).closest('section')
  expect(within(section).getByText(/Pay only the difference/)).toBeTruthy()
  expect(within(section).getByText(/Paystack may add a processing fee/)).toBeTruthy()
  expect(within(section).queryByText('Classic')).toBeNull()
  expect(screen.getByText('Refunded')).toBeTruthy()
  await user.click(within(section).getByRole('button', { name: /Upgrade to Plus for ₦500/ }))
  await waitFor(() => expect(assign).toHaveBeenCalledWith('https://checkout.paystack.com/up'))
  expect(api.post).toHaveBeenCalledWith('/events/E1/payments', { tier: 'plus' })
})

test('an event over its plan keeps its guests and is told to upgrade; older-price plans go to support', async () => {
  state.plan = { tier: 'free', ...plans[0], activatedAt: '2030-01-01T12:00:00Z' }
  state.guests = 25; state.invitations = 4
  state.upgradeNeedsSupport = true
  mount('/events/E1/plan')
  expect(await screen.findByText(/You have invited 25 guests, more than Classic covers/)).toBeTruthy()
  expect(screen.getByText(/25/, { selector: 'strong' })).toBeTruthy()
  expect(screen.getByText(/bought at earlier prices/)).toBeTruthy()
  expect(screen.queryByRole('heading', { name: 'Upgrade this event' })).toBeNull()
})

test('the dashboard measures the plan in people, not invitations', async () => {
  state.plan = activePlan
  mount('/events/E1')
  expect(await screen.findByText('of 100 on your plan')).toBeTruthy()
})
