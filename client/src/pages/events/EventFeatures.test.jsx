import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import EventManagementPage from './EventManagementPage'
import PublicEventInvitationPage from './PublicEventInvitationPage'
import { EventCheckInScanPage } from './EventCheckInPage'
import api from '../../utils/api'
import { toast } from '../../utils/toast'
import { findErrorToast } from '../../test/errorToasts'

vi.mock('../../utils/api', () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }))
vi.mock('@iconify/react', () => ({ Icon: () => null }))
vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn(async () => 'data:image/png;base64,UVI=') } }))
vi.mock('../../utils/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }))

const wedding = { id: 'W1', type: 'wedding', setupState: 'ready', revision: 4, shared: { title: 'Ada and Tobi', eventDate: '2031-06-01', timezone: 'Africa/Lagos', locationState: 'to_be_announced' }, wedding: { partner1Name: 'Ada', partner2Name: 'Tobi' } }
const birthday = { ...wedding, id: 'B1', type: 'birthday', shared: { ...wedding.shared, title: 'Robin turns 30' }, wedding: undefined, birthday: { honoreeName: 'Robin', organizerName: 'Pat' } }
const settings = { template: 'minimalist', accent: '#96702e', message: 'Join us', published: true, rsvpDeadline: null }
const locked = { available: false, reason: 'entitlement_pending' }, open = { available: true, reason: 'included' }
const pending = { available: false, reason: 'decision_required' }
const features = (premium) => ({ schedule: open, faq: open, wishes: open, gifts: open, whatsappManual: open, gallery: premium ? open : locked, checkIn: premium ? open : locked, seating: premium ? open : locked, whatsappCloud: pending, giftPayments: pending })
const content = (premium = false, extra = {}) => ({ schedule: [], faq: { enabled: false, items: [] }, wishes: { enabled: true, requireApproval: true }, gallery: { photos: [], maxPhotos: 15 }, gifts: { enabled: false, note: '', bankName: '', accountName: '', accountNumber: '' }, features: features(premium), ...extra })
let premium = false
beforeEach(() => {
  vi.resetAllMocks(); premium = false
  localStorage.setItem('token', 'owner-token'); localStorage.setItem('user', JSON.stringify({ id: 'A', role: 'user', accountMode: 'events' }))
  api.get.mockImplementation(async path => {
    const event = path.includes('B1') ? birthday : wedding
    if (path.endsWith('/content')) return { data: { event, content: content(premium) } }
    if (path.endsWith('/wishes')) return { data: { settings: { enabled: true, requireApproval: true }, wishes: [{ id: 'r1', guestName: 'Guest One', message: 'Congratulations!', attending: 'Yes', status: 'pending' }] } }
    if (path.endsWith('/seating')) return { data: { tables: [{ id: 't1', name: 'Table 1', shape: 'circle', capacity: 4, revision: 0, seatsUsed: 3, guests: [{ id: 'g1', guestName: 'Guest One', response: 'Yes', seats: 3 }] }], unassigned: [{ id: 'g2', guestName: 'Guest Two', response: null, seats: 2 }, { id: 'g3', guestName: 'Declined Guest', response: 'No', seats: 0 }] } }
    if (path.includes('/guests')) return { data: { guests: [{ id: 'g2', guestName: 'Guest Two', allowedGuests: 2, category: 'Family', revision: 0, token: 't'.repeat(48), phoneNumber: '2348031234567', whatsapp: { invitationAt: null, reminderAt: null }, response: null }], total: 1, page: 1, pages: 1 } }
    if (path.endsWith('/check-in')) return { data: { pinEnabled: true, guests: [{ id: 'g1', guestName: 'Guest One', allowedGuests: 3, confirmedGuests: 2, response: 'Yes', checkedIn: false, checkInToken: 'a'.repeat(48) }, { id: 'g2', guestName: 'Guest Two', allowedGuests: 1, confirmedGuests: 0, response: null, checkedIn: false, checkInToken: null }] } }
    return { data: { event, settings, publicationEnabled: true, features: features(premium), counts: { invitations: 2, invited: 4, attending: 2, accepted: 1, declined: 0, awaiting: 1, checkedIn: 1, checkedInPeople: 2 } } }
  })
})
function mount(path) {
  const router = createMemoryRouter([
    ...['schedule', 'faq', 'gallery', 'wishes', 'seating', 'gifts', 'guests', 'check-in'].map(view => ({ path: `/events/:id/${view}`, element: <EventManagementPage view={view} /> })),
    { path: '/events/:id', element: <EventManagementPage /> },
    { path: '/event-invite/:token', element: <PublicEventInvitationPage /> },
    { path: '/event-check-in/:token', element: <EventCheckInScanPage /> },
  ], { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

test('schedule editor saves ordered items with the event revision and uses birthday wording', async () => {
  const user = userEvent.setup()
  api.put.mockImplementation(async (path, body) => ({ data: { event: { ...birthday, revision: 5 }, content: content(false, { schedule: body.items.map(item => ({ location: '', description: '', ...item })) }) } }))
  mount('/events/B1/schedule')
  await screen.findByRole('heading', { name: 'Party program' })
  expect(screen.getByRole('link', { name: 'Program' }).getAttribute('aria-current')).toBe('page')
  await user.click(screen.getByRole('button', { name: 'Cake and candles' }))
  await user.click(screen.getByRole('button', { name: 'Guests arrive' }))
  const times = screen.getAllByLabelText('Starts')
  await user.type(times[0], '16:00'); await user.type(times[1], '15:00')
  expect(screen.queryByRole('button', { name: /^Move/ })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Save program' }))
  await screen.findByText('Saved. Your invitation now shows these changes.')
  expect(api.put).toHaveBeenCalledWith('/events/B1/schedule', { revision: 4, items: [
    { title: 'Cake and candles', startTime: '16:00', location: '', description: '' },
    { title: 'Guests arrive', startTime: '15:00', location: '', description: '' }] })
  expect(screen.getByRole('button', { name: 'Save program' }).disabled).toBe(true)
})

test('schedule editor stops an end before its start, and saves overnight moments as such', async () => {
  const user = userEvent.setup()
  const load = api.get.getMockImplementation()
  api.get.mockImplementation(async path => path.endsWith('/content') ? { data: { event: birthday, content: content(false, { schedule: [{ title: 'Welcome', startTime: '14:53', endTime: '11:55', endInvalid: true, location: '', description: '' }] }) } } : load(path))
  api.put.mockImplementation(async (path, body) => ({ data: { event: { ...birthday, revision: 5 }, content: content(false, { schedule: body.items }) } }))
  mount('/events/B1/schedule')
  await screen.findByText(/Guests don’t see this end time/)
  await user.click(screen.getByRole('button', { name: 'Custom moment' }))
  await user.type(screen.getAllByLabelText('Title')[1], 'After party')
  await user.type(screen.getAllByLabelText('Starts')[1], '00:30')
  await user.click(screen.getByRole('button', { name: 'Save program' }))
  expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/“Welcome” starts at 2:53 PM but ends at 11:55 AM/))
  expect(api.put).not.toHaveBeenCalled()
  await user.clear(screen.getAllByLabelText(/^Ends \(optional\)/)[0]); await user.type(screen.getAllByLabelText(/^Ends \(optional\)/)[0], '01:00')
  await user.click(screen.getByLabelText('Ends the next day'))
  await user.click(screen.getByLabelText('On the next day'))
  await user.click(screen.getByRole('button', { name: 'Save program' }))
  await screen.findByText('Saved. Your invitation now shows these changes.')
  expect(api.put.mock.calls[0][1].items).toMatchObject([{ title: 'Welcome', endTime: '01:00', endsNextDay: true }, { title: 'After party', startTime: '00:30', nextDay: true }])
})

test('FAQ editor reuses the FAQ limits and saves enabled questions', async () => {
  const user = userEvent.setup()
  api.put.mockImplementation(async (path, body) => ({ data: { event: { ...wedding, revision: 5 }, content: content(false, { faq: { enabled: body.enabled, items: body.items } }) } }))
  mount('/events/W1/faq')
  await screen.findByRole('heading', { name: 'Frequently asked questions' })
  await user.click(screen.getByLabelText('Show FAQ on the invitation'))
  expect(screen.getByRole('button', { name: 'Save FAQ' }).disabled).toBe(true)
  await user.click(screen.getByRole('button', { name: 'Add question' }))
  await user.type(screen.getByLabelText(/^Question/), 'Is there parking?')
  await user.type(screen.getByLabelText(/^Answer/), 'Yes, on site.')
  await user.click(screen.getByRole('button', { name: 'Save FAQ' }))
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/events/W1/faq', { revision: 4, enabled: true, items: [{ question: 'Is there parking?', answer: 'Yes, on site.' }] }))
})

test('gated gallery and check-in explain the lock without exposing working-looking controls', async () => {
  mount('/events/W1/gallery')
  await screen.findByRole('heading', { name: 'Gallery & Memories is not available for new events yet' })
  expect(screen.queryByLabelText(/Add photos/)).toBeNull()
  expect(screen.queryByRole('button', { name: /upload/i })).toBeNull()
})

test('Gallery & Memories saves heading, layout, visibility, order and captions with the revision', async () => {
  const user = userEvent.setup()
  premium = true
  const photos = [{ id: 'p1', url: 'https://res.cloudinary.com/x/1.png', caption: '' }, { id: 'p2', url: 'https://res.cloudinary.com/x/2.png', caption: 'Lagos' }]
  const gallery = { photos, maxPhotos: 15, visible: true, heading: '', subheading: '', layout: 'slideshow', defaultHeading: 'Through the Years' }
  const base = api.get.getMockImplementation()
  api.get.mockImplementation(async path => path.endsWith('/content') ? { data: { event: { ...birthday, revision: 3 }, content: content(true, { gallery }) } } : base(path))
  api.put.mockImplementation(async (path, body) => ({ data: { event: { ...birthday, revision: 4 }, content: content(true, { gallery: { ...gallery, heading: body.heading, layout: body.layout, visible: body.visible, photos: body.order.map(id => ({ ...photos.find(p => p.id === id), caption: body.captions[id] })) } }) } }))
  mount('/events/B1/gallery')
  const heading = await screen.findByLabelText(/^Section heading/)
  expect(heading.getAttribute('placeholder')).toBe('Through the Years')
  expect(screen.getByRole('region', { name: 'Through the Years' })).toBeTruthy()
  await user.type(heading, 'Thirty years of Robin')
  await user.click(screen.getByRole('radio', { name: /Masonry/ }))
  await user.type(screen.getByLabelText('Caption for photo 1 (optional)'), 'First steps')
  await user.click(screen.getByRole('button', { name: 'Move photo 2 earlier' }))
  // Removing or replacing waits until edits are saved, so nothing is lost.
  expect(screen.getByRole('button', { name: 'Remove photo 1' }).disabled).toBe(true)
  await user.click(screen.getByRole('switch', { name: 'Show the gallery on the invitation' }))
  await user.click(screen.getByRole('button', { name: 'Save gallery' }))
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/events/B1/gallery', { revision: 3, visible: false, heading: 'Thirty years of Robin', subheading: '', layout: 'masonry', order: ['p2', 'p1'], captions: { p1: 'First steps', p2: 'Lagos' } }))
})

test('Gallery & Memories opens for an event that has no photos yet', async () => {
  premium = true
  const gallery = { photos: [], maxPhotos: 25, visible: true, heading: '', subheading: '', layout: 'slideshow', defaultHeading: 'Gallery' }
  const base = api.get.getMockImplementation()
  api.get.mockImplementation(async path => path.endsWith('/content') ? { data: { event: birthday, content: content(true, { gallery }) } } : base(path))
  mount('/events/B1/gallery')
  expect(await screen.findByLabelText(/^Section heading/)).toBeTruthy()
  expect(screen.getByText(/No photos yet/)).toBeTruthy()
})

test('wish moderation approves a wish through the event-scoped endpoint', async () => {
  const user = userEvent.setup()
  api.patch.mockResolvedValue({ data: { id: 'r1', status: 'approved' } })
  mount('/events/W1/wishes')
  const item = (await screen.findByRole('heading', { name: 'Guest One' })).closest('li')
  expect(within(item).getByText('“Congratulations!”')).toBeTruthy()
  await user.click(within(item).getByRole('button', { name: 'Approve' }))
  await screen.findByText('Wish from Guest One is now visible.')
  expect(api.patch).toHaveBeenCalledWith('/events/W1/wishes/r1', { status: 'approved' })
})

test('check-in panel shows entry QR only for confirmed guests and checks a guest in', async () => {
  premium = true
  const user = userEvent.setup()
  api.post.mockResolvedValue({ data: { message: 'Guest checked in successfully.', guest: {} } })
  mount('/events/W1/check-in')
  const first = (await screen.findByRole('heading', { name: 'Guest One' })).closest('li')
  const second = screen.getByRole('heading', { name: 'Guest Two' }).closest('li')
  expect(within(second).queryByRole('button', { name: 'Check in' })).toBeNull()
  expect(within(second).queryByRole('button', { name: 'Entry QR' })).toBeNull()
  await user.click(within(first).getByRole('button', { name: 'Entry QR' }))
  expect(await screen.findByAltText('Entry QR code for Guest One')).toBeTruthy()
  await user.click(within(first).getByRole('button', { name: 'Check in' }))
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Guest One: Guest checked in successfully.'))
  expect(api.post).toHaveBeenCalledWith('/events/W1/check-in/g1')
})

test('public invitation shows schedule, FAQ, approved wishes, gallery and entry pass only when provided', async () => {
  api.get.mockResolvedValue({ data: { event: birthday, settings, guest: { guestName: 'Taylor', allowedGuests: 2 }, response: { attending: 'Yes', numberOfGuests: 2 }, closed: false,
    entry: { token: 'b'.repeat(48), checkedIn: false },
    content: { schedule: [{ title: 'Cake and candles', startTime: '16:30', location: 'Garden', description: '' }], faq: { items: [{ question: 'Dress code?', answer: 'Bright colours.' }] }, gallery: [{ url: 'https://res.cloudinary.com/x/1.png' }], wishes: [{ guestName: 'Guest One', message: 'Happy birthday!' }] } } })
  const user = userEvent.setup()
  mount('/event-invite/token')
  expect(await screen.findByRole('heading', { name: 'Party program' })).toBeTruthy()
  expect(screen.getByText('4:30 PM')).toBeTruthy()
  expect(await screen.findByAltText('Entry QR code for Taylor')).toBeTruthy()
  expect(screen.getByAltText('Photo 1 of 1')).toBeTruthy()
  expect(screen.getByText('“Happy birthday!”')).toBeTruthy()
  const question = screen.getByRole('button', { name: 'Dress code?' })
  expect(question.getAttribute('aria-expanded')).toBe('false')
  await user.click(question)
  expect(screen.getByText('Bright colours.').closest('[hidden]')).toBeNull()
})

test('public invitation without Phase 4B content renders no empty sections', async () => {
  api.get.mockResolvedValue({ data: { event: wedding, settings, guest: { guestName: 'Taylor', allowedGuests: 2 }, response: null, closed: false, entry: null, content: { schedule: [], faq: null, gallery: [], wishes: null } } })
  mount('/event-invite/token')
  await screen.findByText('Dear Taylor,')
  for (const name of ['Schedule', 'Program', 'Gallery', 'Wish wall', 'Your entry pass']) expect(screen.queryByRole('region', { name })).toBeNull()
})

test('usher scan asks for the PIN, stores the usher session and checks the guest in', async () => {
  localStorage.clear()
  const user = userEvent.setup()
  api.get.mockResolvedValue({ data: { event: { title: 'Ada and Tobi', type: 'wedding' }, pinEnabled: true, guest: { guestName: 'Entry Guest', allowedGuests: 3, confirmedGuests: 2, response: 'Yes', checkedIn: false } } })
  api.post.mockImplementation(async path => path.endsWith('/access') ? { data: { accessToken: 'usher-token' } }
    : { data: { message: 'Guest checked in successfully.', guest: { guestName: 'Entry Guest', allowedGuests: 3, confirmedGuests: 2, response: 'Yes', checkedIn: true, checkedInAt: '2030-01-01T12:00:00Z' } } })
  mount(`/event-check-in/${'c'.repeat(48)}`)
  await screen.findByRole('heading', { name: 'Entry Guest' })
  await user.type(screen.getByLabelText('Event check-in PIN'), '482913')
  await user.click(screen.getByRole('button', { name: 'Unlock check-in' }))
  await screen.findByText('Checked in. Welcome them in!')
  expect(api.post).toHaveBeenCalledWith(`/public-events/check-in/${'c'.repeat(48)}/access`, { pin: '482913' }, { skipAuth: true })
  expect(api.post).toHaveBeenLastCalledWith(`/public-events/check-in/${'c'.repeat(48)}`, { accessToken: 'usher-token' })
  expect(sessionStorage.getItem('vowlink_event_checkin_access')).toBe('usher-token')
})

test('seating seats only guests who need a seat and moves them with the event-scoped endpoint', async () => {
  premium = true
  const user = userEvent.setup()
  api.put.mockImplementation(async () => ({ data: { tables: [], unassigned: [] } }))
  mount('/events/B1/seating')
  expect((await screen.findByRole('heading', { name: 'Table 1' })).closest('li').textContent).toContain('3 / 4 seats')
  const waiting = screen.getByText('Guest Two').closest('li')
  expect(within(waiting).getByText('2 seats held (awaiting reply)')).toBeTruthy()
  const declined = screen.getByText('Declined Guest').closest('li')
  expect(within(declined).queryByRole('combobox')).toBeNull()
  await user.selectOptions(within(waiting).getByLabelText('Seat Guest Two at'), 't1')
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/events/B1/seating/guests/g2', { tableId: 't1' }))
  await screen.findByText('Guest Two seated.')
})

test('deleting a table asks in a VowLink dialog, never a browser confirm', async () => {
  premium = true
  const user = userEvent.setup()
  const native = vi.spyOn(window, 'confirm')
  api.delete.mockResolvedValue({ data: { tables: [], unassigned: [] } })
  mount('/events/B1/seating')
  await user.click(await screen.findByRole('button', { name: 'Delete Table 1' }))
  let dialog = await screen.findByRole('alertdialog')
  expect(within(dialog).getByText('Delete Table 1?')).toBeTruthy()
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  expect(api.delete).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Delete Table 1' }))
  dialog = await screen.findByRole('alertdialog')
  await user.click(within(dialog).getByRole('button', { name: 'Delete table' }))
  await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/events/B1/seating/tables/t1'))
  expect(native).not.toHaveBeenCalled()
  native.mockRestore()
})

test('gift details save without any payment wording that implies VowLink collects money', async () => {
  const user = userEvent.setup()
  api.put.mockImplementation(async (path, body) => ({ data: { event: { ...birthday, revision: 5 }, content: content(false, { gifts: { ...body, revision: undefined } }) } }))
  mount('/events/B1/gifts')
  await screen.findByRole('heading', { name: 'Gifts' })
  await user.click(screen.getByLabelText('Show gift details on invitations'))
  await user.type(screen.getByLabelText('Note to guests'), 'Your presence is enough.')
  await user.click(screen.getByRole('button', { name: 'Save gift details' }))
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/events/B1/gifts', { revision: 4, enabled: true, note: 'Your presence is enough.', bankName: '', accountName: '', accountNumber: '' }))
  // Online gifts are switched off on this server, so their panel is not shown.
  expect(screen.queryByRole('heading', { name: 'Online gifts' })).toBeNull()
})

test('with online gifts on, the switch stays out of the saved details and guests do not see the bank account', async () => {
  const user = userEvent.setup()
  const base = api.get.getMockImplementation()
  api.get.mockImplementation(async path => {
    if (path.endsWith('/content')) return { data: { event: birthday, content: content(false, { gifts: { enabled: true, online: true, note: 'Thank you', bankName: 'Test Bank', accountName: 'Test Name', accountNumber: '0000000000' } }) } }
    if (path === '/gifts/payout-account') return { data: { enabled: true, feePercent: 5, account: { configured: true, mode: 'test', accountName: 'TEST ACCOUNT NAME', bankName: 'Test Bank', last4: '0000' } } }
    if (path === '/gifts/events/B1') return { data: { online: true, count: 0, totalNgn: 0, payout: { last4: '0000' }, gifts: [] } }
    return base(path)
  })
  api.put.mockImplementation(async (path, body) => ({ data: { event: { ...birthday, revision: 5 }, content: content(false, { gifts: { ...body, online: true, revision: undefined } }) } }))
  mount('/events/B1/gifts')
  expect(await screen.findByRole('heading', { name: 'Online gifts' })).toBeTruthy()
  expect(screen.getByText(/Online gifts are on, so guests do not see these bank details/)).toBeTruthy()
  expect(screen.getByRole('switch').checked).toBe(true)
  await user.type(screen.getByLabelText('Note to guests'), '!')
  await user.click(screen.getByRole('button', { name: 'Save gift details' }))
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/events/B1/gifts', { revision: 4, enabled: true, note: 'Thank you!', bankName: 'Test Bank', accountName: 'Test Name', accountNumber: '0000000000' }))
})

test('WhatsApp reminder records the share first, then opens the organizer’s own WhatsApp with the guest link', async () => {
  const user = userEvent.setup()
  const tab = { location: { href: '' }, close: vi.fn() }
  vi.spyOn(window, 'open').mockReturnValue(tab)
  api.post.mockResolvedValue({ data: { phoneNumber: '2348031234567' } })
  mount('/events/W1/guests')
  const row = (await screen.findByRole('heading', { name: 'Guest Two' })).closest('li')
  await user.click(within(row).getByRole('button', { name: 'More actions for Guest Two' }))
  await user.click(within(row).getByRole('button', { name: 'WhatsApp reminder' }))
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('WhatsApp opened for Guest Two. Press send in WhatsApp to deliver it.'))
  expect(api.post).toHaveBeenCalledWith('/events/W1/guests/g2/whatsapp-share', { kind: 'reminder' })
  expect(tab.location.href).toMatch(/^https:\/\/wa\.me\/2348031234567\?text=/)
  expect(decodeURIComponent(tab.location.href)).toContain(`/event-invite/${'t'.repeat(48)}`)
})

test('a refused reminder closes the blank tab and explains the cooldown', async () => {
  const user = userEvent.setup()
  const tab = { location: { href: '' }, close: vi.fn() }
  vi.spyOn(window, 'open').mockReturnValue(tab)
  api.post.mockRejectedValue({ response: { status: 409, data: { message: 'A reminder was already shared with this guest in the last 24 hours.' } } })
  mount('/events/W1/guests')
  const row = (await screen.findByRole('heading', { name: 'Guest Two' })).closest('li')
  await user.click(within(row).getByRole('button', { name: 'More actions for Guest Two' }))
  await user.click(within(row).getByRole('button', { name: 'WhatsApp reminder' }))
  await findErrorToast('A reminder was already shared with this guest in the last 24 hours.')
  expect(tab.close).toHaveBeenCalled()
  expect(tab.location.href).toBe('')
})

test('mobile drawer lists every page once, explains locked tools and closes when a page is chosen', async () => {
  const user = userEvent.setup()
  const router = mount('/events/W1')
  await user.click(await screen.findByRole('button', { name: 'Open menu' }))
  const drawer = screen.getByRole('dialog', { name: 'Event navigation' })
  expect(document.activeElement).toBe(within(drawer).getByRole('button', { name: 'Close menu' }))
  const pages = within(drawer).getByRole('navigation', { name: 'Event pages' })
  expect(within(pages).getAllByRole('link').map(link => link.getAttribute('href'))).toEqual(['', '/setup', '/plan', '/lifecycle', '/guests', '/invitation', '/whatsapp', '/wishes', '/schedule', '/faq', '/gallery', '/gifts', '/seating', '/check-in'].map(path => `/events/W1${path}`))
  expect(within(pages).getByRole('link', { name: /Overview/ }).getAttribute('aria-current')).toBe('page')
  expect(within(pages).getByText('Included in Pro')).toBeTruthy()
  await user.click(within(pages).getByRole('link', { name: 'Wishes' }))
  expect(drawer.hasAttribute('open')).toBe(false)
  await waitFor(() => expect(router.state.location.pathname).toBe('/events/W1/wishes'))
})

test('guest search and reply filter look across every page of the list', async () => {
  const user = userEvent.setup()
  const person = (id, guestName, response = null) => ({ id, guestName, allowedGuests: 2, category: 'Family', revision: 0, token: 't'.repeat(48), whatsapp: {}, response })
  const base = api.get.getMockImplementation()
  api.get.mockImplementation(async path => path.includes('/guests?page=1') ? { data: { guests: [person('a', 'Ada Obi')], total: 2, page: 1, pages: 2 } }
    : path.includes('/guests?page=2') ? { data: { guests: [person('b', 'Bola Ade', { attending: 'Yes', numberOfGuests: 2 })], total: 2, page: 2, pages: 2 } } : base(path))
  mount('/events/W1/guests')
  await screen.findByRole('heading', { name: 'Ada Obi' })
  await user.type(screen.getByRole('searchbox', { name: 'Search guests' }), 'bola')
  await screen.findByRole('heading', { name: 'Bola Ade' })
  expect(screen.queryByRole('heading', { name: 'Ada Obi' })).toBeNull()
  await user.click(screen.getByRole('button', { name: /^Awaiting/ }))
  expect(await screen.findByText(/No guests match/)).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Clear search' }))
  await screen.findByRole('heading', { name: 'Ada Obi' })
})

test('a server failure keeps the guest form open with its details, then save and add another continues', async () => {
  const user = userEvent.setup()
  api.post.mockRejectedValueOnce({ response: { status: 500, data: { message: 'Could not save event details. Please try again.' } } }).mockResolvedValue({ data: { guest: { id: 'new' } } })
  mount('/events/W1/guests')
  await user.click(await screen.findByRole('button', { name: 'Add guest' }))
  await user.type(screen.getByLabelText('Guest name'), 'Taylor')
  await user.click(screen.getByRole('button', { name: 'Save and add another' }))
  expect((await screen.findByRole('alert')).textContent).toContain('This guest could not be saved because of a server problem')
  expect(screen.getByLabelText('Guest name').value).toBe('Taylor')
  await user.click(screen.getByRole('button', { name: 'Save and add another' }))
  await screen.findByText('Taylor saved. Add the next guest.')
  expect(screen.getByLabelText('Guest name').value).toBe('')
  expect(api.post.mock.calls[0][2].headers['Idempotency-Key']).toBe(api.post.mock.calls[1][2].headers['Idempotency-Key'])
})
