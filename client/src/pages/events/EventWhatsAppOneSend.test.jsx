import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import EventWhatsAppOneSend from './EventWhatsAppOneSend'
import { EventScopeContext } from './eventScope'
import api from '../../utils/api'
import { toast } from '../../utils/toast'

vi.mock('../../utils/api', () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }))
vi.mock('@iconify/react', () => ({ Icon: () => null }))
vi.mock('../../utils/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn(), loading: vi.fn(() => 'loading-id'), dismiss: vi.fn() } }))

const guest = (id, guestName, extra = {}) => ({ id, guestName, category: 'Family', group: '', phoneLast4: '4567', eligibility: 'ready', whatsappStatus: null, optedOut: false, ...extra })
const counts = { total: 2, skipped: 0, pending: 0, dispatching: 0, accepted: 0, sent: 0, delivered: 2, read: 0, failed: 0, undelivered: 0, unknown: 0 }
const batch = { id: 'b1', status: 'completed', transport: 'simulated', createdAt: '2031-01-01T10:00:00Z', counts,
  credits: { consumed: 2, refunded: 0, reserved: 0 }, sends: [{ id: 's1', guestName: 'Ada Obi', phoneLast4: '4567', status: 'delivered' }, { id: 's2', guestName: 'Bayo Ade', phoneLast4: '4567', status: 'delivered' }] }
let overview
function base(extra = {}) {
  return { access: { available: true, reason: 'included' }, published: true, publicationEnabled: true, transport: 'simulated', checkoutConfigured: true,
    usage: { included: 0, extra: 10, limit: 10, used: 0, remaining: 10 }, packs: [{ id: 'pack_100', sends: 100, priceInNgn: 5000 }, { id: 'pack_250', sends: 250, priceInNgn: 12000 }],
    preview: { text: 'Hello {guest}, you are specially invited to celebrate the wedding of Ada and Tobi on Saturday.\n\nTap the button below to view your personal invitation and RSVP.', buttonLabel: 'Visit Invitation', footer: 'Powered by VowLink', photoUrl: '' },
    guests: [guest('g1', 'Ada Obi'), guest('g2', 'Bayo Ade'), guest('g3', 'Chi Eze', { eligibility: 'opted_out', optedOut: true }), guest('g4', 'Dayo Bello', { eligibility: 'no_phone', phoneLast4: '' })],
    batches: [], ...extra }
}
beforeEach(() => {
  vi.resetAllMocks()
  toast.loading.mockReturnValue('loading-id')
  overview = base()
  api.get.mockImplementation(async path => path.includes('/batches/') ? { data: { batch } } : { data: overview })
})
function mount(path = '/events/W1/whatsapp') {
  const router = createMemoryRouter([{ path: '/events/:id/whatsapp', element: <EventScopeContext.Provider value={() => true}><EventWhatsAppOneSend id="W1" /></EventScopeContext.Provider> }], { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

test('Classic and Plus events see a Pro explanation instead of One-Send', async () => {
  overview = base({ access: { available: false, reason: 'upgrade_required' } })
  mount()
  expect(await screen.findByRole('heading', { name: /whatsapp one-send/i })).toBeTruthy()
  expect(screen.getByRole('link', { name: /upgrade to pro/i }).getAttribute('href')).toBe('/events/W1/plan')
  expect(screen.getByText(/manual whatsapp sharing stays free/i)).toBeTruthy()
  expect(screen.queryByRole('button', { name: /buy credits/i })).toBeNull()
})

test('shows the balance, the simulation notice, and only lets ready guests be selected', async () => {
  mount()
  expect((await screen.findByRole('region', { name: 'Send summary' })).textContent).toContain('10 credits available')
  expect(screen.getByRole('note').textContent).toMatch(/simulated sending/i)
  expect(screen.getByRole('checkbox', { name: 'Select Ada Obi' }).disabled).toBe(false)
  await userEvent.click(screen.getByRole('button', { name: /^all/i }))
  expect(screen.getByRole('checkbox', { name: 'Select Chi Eze' }).disabled).toBe(true)
  expect(screen.getByText('Opted out')).toBeTruthy()
  expect(screen.getByRole('checkbox', { name: 'Select Dayo Bello' }).disabled).toBe(true)
})

test('warns about insufficient credits and offers to buy instead of sending', async () => {
  overview = base({ usage: { included: 0, extra: 1, limit: 1, used: 0, remaining: 1 } })
  mount()
  await userEvent.click(await screen.findByRole('checkbox', { name: /select all ready guests shown/i }))
  const bar = screen.getByRole('region', { name: 'Send summary' })
  expect(bar.textContent).toContain('Needs 2 credits · you have 1')
  expect(within(bar).queryByRole('button', { name: /review and send/i })).toBeNull()
  await userEvent.click(within(bar).getByRole('button', { name: /buy credits/i }))
  expect(await screen.findByRole('dialog', { name: /buy whatsapp credits/i })).toBeTruthy()
})

test('confirms in a dialog, requires consent, sends once with one idempotency key, then tracks progress', async () => {
  api.post.mockResolvedValue({ data: { replay: false, batch: { ...batch, status: 'processing', counts: { ...counts, delivered: 0, pending: 2 } }, usage: { included: 0, extra: 10, limit: 10, used: 2, remaining: 8 } } })
  mount()
  await userEvent.click(await screen.findByRole('checkbox', { name: 'Select Ada Obi' }))
  await userEvent.click(screen.getByRole('checkbox', { name: 'Select Bayo Ade' }))
  expect(screen.getByRole('region', { name: 'Send summary' }).textContent).toContain('Uses 2 credits · 8 left after sending')
  await userEvent.click(screen.getByRole('button', { name: /review and send/i }))
  const dialog = await screen.findByRole('alertdialog')
  const send = within(dialog).getByRole('button', { name: 'Send 2 invitations' })
  expect(send.disabled).toBe(true)
  await userEvent.click(within(dialog).getByRole('checkbox'))
  await userEvent.dblClick(send)
  await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1))
  const [path, body] = api.post.mock.calls[0]
  expect(path).toBe('/events/W1/whatsapp/batches')
  expect(body).toMatchObject({ guestIds: ['g1', 'g2'], consent: true })
  expect(body.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/)
  expect(toast.success).toHaveBeenCalledWith('Sending 2 WhatsApp invitations', expect.objectContaining({ description: expect.stringMatching(/simulated/i) }))
  expect(await screen.findByText(/2 of 2 delivered/i, {}, { timeout: 3000 })).toBeTruthy()
})

test('an insufficient-credit response from the server shows a popup and refreshes the balance', async () => {
  api.post.mockRejectedValue({ response: { status: 402, data: { code: 'INSUFFICIENT_CREDITS', message: 'You need 2 credits but have 1. Nothing was sent or charged.' } } })
  mount()
  await userEvent.click(await screen.findByRole('checkbox', { name: /select all ready guests shown/i }))
  await userEvent.click(screen.getByRole('button', { name: /review and send/i }))
  const dialog = await screen.findByRole('alertdialog')
  await userEvent.click(within(dialog).getByRole('checkbox'))
  await userEvent.click(within(dialog).getByRole('button', { name: /send 2 invitations/i }))
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Not enough WhatsApp credits', { description: 'You need 2 credits but have 1. Nothing was sent or charged.' }))
  await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2))
  expect(screen.queryByRole('alert')).toBeNull()
})

test('returning from checkout verifies the payment once and clears the reference', async () => {
  api.post.mockResolvedValue({ data: { status: 'success', sends: 100, added: false, usage: { remaining: 110 } } })
  const router = mount('/events/W1/whatsapp?reference=vowlink-wa-abc&trxref=vowlink-wa-abc')
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/events/W1/whatsapp/packs/vowlink-wa-abc/verify'))
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('100 WhatsApp credits added', expect.objectContaining({ id: 'loading-id' })))
  await waitFor(() => expect(router.state.location.search).toBe(''))
  expect(api.post).toHaveBeenCalledTimes(1)
})

test('lists send history with per-guest details', async () => {
  overview = base({ batches: [batch] })
  mount()
  await userEvent.click(await screen.findByRole('button', { name: /view details of the send/i }))
  const sheet = await screen.findByRole('dialog', { name: 'Send details' })
  expect(within(sheet).getByText('Credits: 2 used · 0 refunded')).toBeTruthy()
  expect(within(sheet).getAllByText('Delivered')).toHaveLength(2)
})

test('marks a guest as opted out from the row menu', async () => {
  api.put.mockResolvedValue({ data: {} })
  mount()
  await userEvent.click(await screen.findByRole('button', { name: 'More actions for Ada Obi' }))
  await userEvent.click(screen.getByRole('button', { name: /mark as opted out/i }))
  expect(api.put).toHaveBeenCalledWith('/events/W1/whatsapp/guests/g1/opt-out', { optedOut: true })
  expect(toast.success).toHaveBeenCalledWith('Ada Obi won’t receive WhatsApp invitations')
})
