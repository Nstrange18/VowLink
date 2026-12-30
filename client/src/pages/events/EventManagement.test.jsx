import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import EventManagementPage from './EventManagementPage'
import PublicEventInvitationPage from './PublicEventInvitationPage'
import AdminLoginPage from '../admin/AdminLoginPage'
import api from '../../utils/api'
import { authDestination } from '../../utils/authDestination'
import { toast } from '../../utils/toast'

vi.mock('../../utils/api', () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() } }))
vi.mock('@iconify/react', () => ({ Icon: () => null }))
vi.mock('../../utils/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
const wedding = { id: 'A1', type: 'wedding', setupState: 'ready', revision: 1, shared: { title: 'Alex and Sam', eventDate: '2031-06-01', timezone: 'UTC', locationState: 'to_be_announced' }, wedding: { partner1Name: 'Alex', partner2Name: 'Sam' } }
const birthday = { ...wedding, id: 'A2', type: 'birthday', shared: { ...wedding.shared, title: 'Robin birthday' }, wedding: undefined, birthday: { honoreeName: 'Robin', organizerName: 'Pat' } }
const settings = { template: 'minimalist', accent: '#96702e', message: 'Join the celebration', published: true, rsvpDeadline: null }
const dashboard = event => ({ event, settings, publicationEnabled: true, counts: { invitations: 2, invited: 5, attending: 3, accepted: 1, declined: 0, awaiting: 1 } })
beforeEach(() => {
  vi.resetAllMocks()
  localStorage.setItem('token', 'A-token'); localStorage.setItem('refreshToken', 'A-refresh'); localStorage.setItem('user', JSON.stringify({ id: 'A', role: 'user', accountMode: 'events' }))
  api.get.mockImplementation(async path => ({ data: path.includes('guests') ? { guests: [], total: 0, page: 1, pages: 0 } : path.startsWith('/public-events') ? { event: birthday, settings, guest: { guestName: 'Taylor', allowedGuests: 3 } } : dashboard(path.includes('A2') ? birthday : wedding) }))
})
function mount(path) {
  const router = createMemoryRouter([
    { path: '/events/:id', element: <EventManagementPage /> },
    { path: '/events/:id/guests', element: <EventManagementPage view="guests" /> },
    { path: '/events/:id/invitation', element: <EventManagementPage view="invitation" /> },
    { path: '/event-invite/:token', element: <PublicEventInvitationPage /> },
    { path: '/admin/login', element: <AdminLoginPage /> },
  ], { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}
test('dashboard uses server counts and resets visible state when switching workspaces', async () => {
  const router = mount('/events/A1')
  await screen.findByRole('heading', { name: 'Alex and Sam' })
  expect(screen.getByText('Attending').nextSibling.firstChild.textContent).toBe('3')
  await act(async () => { await router.navigate('/events/A2') })
  await screen.findByRole('heading', { name: 'Robin birthday' })
  expect(screen.queryByText('Alex & Sam')).toBeNull()
  expect(api.get).toHaveBeenCalledWith('/events/A2/dashboard')
})
test('guest creation retries the same payload with one key, preserves errors, and prevents duplicate submits', async () => {
  const user = userEvent.setup()
  api.post.mockRejectedValueOnce(new Error('Offline')).mockResolvedValue({ data: { guest: { id: 'guest' } } })
  mount('/events/A1/guests')
  await user.click(await screen.findByRole('button', { name: 'Add guest' }))
  await user.type(screen.getByLabelText('Guest name'), 'Taylor')
  await user.click(screen.getByRole('button', { name: 'Save guest' }))
  await screen.findByRole('alert')
  expect(screen.getByLabelText('Guest name').value).toBe('Taylor')
  await user.click(screen.getByRole('button', { name: 'Save guest' }))
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Guest saved', expect.anything()))
  expect(api.post.mock.calls[0][2].headers['Idempotency-Key']).toBe(api.post.mock.calls[1][2].headers['Idempotency-Key'])
})
test('failed customization save-and-leave retains edits and stays in the correct workspace', async () => {
  const user = userEvent.setup(); const router = mount('/events/A1/invitation')
  const message = await screen.findByLabelText('Invitation message')
  await user.clear(message); await user.type(message, 'Keep my edits')
  api.put.mockRejectedValue({ response: { status: 409, data: { message: 'Changed in another tab.' } } })
  await user.click(screen.getByRole('link', { name: 'Overview' }))
  const dialog = await screen.findByRole('dialog')
  await user.click(within(dialog).getByRole('button', { name: 'Save changes and leave' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(router.state.location.pathname).toBe('/events/A1/invitation')
  expect(message.value).toBe('Keep my edits')
  expect(api.put.mock.calls[0][0]).toBe('/events/A1/invitation')
})
test('public Birthday invitation reuses RSVP form with neutral wording and shows saved attendance', async () => {
  const user = userEvent.setup(); api.post.mockResolvedValue({ data: { response: { attending: 'Yes', numberOfGuests: 2 } } })
  mount('/event-invite/synthetic-token')
  await user.click(await screen.findByRole('button', { name: 'RSVP' }))
  await user.type(screen.getByLabelText('Phone Number *'), '07000000001')
  await user.selectOptions(screen.getByLabelText('How many people will attend, including you?'), '2')
  expect(screen.getByPlaceholderText('A note for the organizer…')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Submit RSVP' }))
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Thank you. Your response has been saved.'))
  expect(screen.getByText('Your response: Attending · 2 people')).toBeTruthy()
  expect(api.post.mock.calls[0][0]).toBe('/public-events/invitations/synthetic-token/rsvp')
})
test('unauthenticated event deep link survives sign-in and ordinary legacy login defaults to Your events', async () => {
  localStorage.clear()
  const user = userEvent.setup(); const router = mount('/events/A2/guests')
  await user.type(await screen.findByLabelText('Email'), 'owner@example.test')
  await user.type(screen.getByLabelText('Password'), 'Password123!')
  api.post.mockResolvedValue({ data: { accessToken: 'new-token', refreshToken: 'new-refresh', user: { id: 'A', role: 'user', accountMode: 'events' } } })
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
  await screen.findByRole('heading', { name: 'Robin birthday' })
  expect(router.state.location.pathname).toBe('/events/A2/guests')
})
test.each(['https://evil.test', '//evil.test', '/events\\evil', '/super-admin/dashboard', '/events\nwrong'])('rejects unsafe intended destination %s', value => expect(authDestination(value)).toBe('/events'))

test('late sign-in cannot replace a different account session', async () => {
  let finish
  api.post.mockReturnValue(new Promise(resolve => { finish = resolve }))
  const user = userEvent.setup(); mount('/admin/login')
  await user.type(screen.getByLabelText('Email'), 'owner@example.test')
  await user.type(screen.getByLabelText('Password'), 'Password123!')
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
  localStorage.setItem('user', JSON.stringify({ id: 'B', role: 'user', accountMode: 'events' }))
  localStorage.setItem('token', 'B-token'); localStorage.setItem('refreshToken', 'B-refresh')
  await act(async () => { finish({ data: { accessToken: 'obsolete-token', refreshToken: 'obsolete-refresh', user: { id: 'A' } } }) })
  expect(localStorage.getItem('token')).toBe('B-token')
  expect(JSON.parse(localStorage.getItem('user')).id).toBe('B')
})
test('invitation photo uploads on its own route, survives a design save without being resent, and removes after confirmation', async () => {
  const user = userEvent.setup({ applyAccept: false })
  const photo = { url: 'https://res.cloudinary.com/synthetic/image/upload/photo.png', updatedAt: '2031-01-01T00:00:00.000Z' }
  api.put.mockImplementation(async (path, body) => ({ data: path.endsWith('/photo')
    ? { event: { ...wedding, revision: 2 }, settings: { ...settings, photo, photoPlacement: 'banner' }, publicationEnabled: true }
    : { event: { ...wedding, revision: 3 }, settings: { ...settings, ...body, photo, revision: undefined }, publicationEnabled: true } }))
  api.delete.mockResolvedValue({ data: { event: { ...wedding, revision: 4 }, settings: { ...settings, photo: null }, publicationEnabled: true } })
  mount('/events/A1/invitation')
  const input = await screen.findByLabelText('Upload photo')
  await user.upload(input, new File(['GIF89a'], 'moving.gif', { type: 'image/gif' }))
  expect(toast.error).toHaveBeenCalledWith('Photo not added', expect.anything())
  expect(api.put).not.toHaveBeenCalled()
  await user.upload(input, new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'stage.png', { type: 'image/png' }))
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/events/A1/invitation/photo', { image: expect.stringMatching(/^data:image\/png;base64,/) }))
  expect(await screen.findByAltText('Current invitation photo')).toBeTruthy()
  expect(toast.success).toHaveBeenCalledWith('Photo added', expect.anything())
  await user.click(screen.getByRole('radio', { name: 'Framed portrait' }))
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2))
  const [path, body] = api.put.mock.calls[1]
  expect(path).toBe('/events/A1/invitation')
  expect(body).toMatchObject({ revision: 2, photoPlacement: 'portrait' })
  expect(body).not.toHaveProperty('photo')
  await user.click(screen.getByRole('button', { name: 'Remove' }))
  const dialog = await screen.findByRole('alertdialog')
  await user.click(within(dialog).getByRole('button', { name: 'Remove photo' }))
  await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/events/A1/invitation/photo'))
  await waitFor(() => expect(screen.queryByAltText('Current invitation photo')).toBeNull())
})
