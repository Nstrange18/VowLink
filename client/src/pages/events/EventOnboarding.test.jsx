import { beforeEach, expect, test, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, MemoryRouter, Route, RouterProvider, Routes } from 'react-router-dom'
import api from '../../utils/api'
import { toast } from '../../utils/toast'
import IdentitySignupPage from './IdentitySignupPage'
import EventsPage from './EventsPage'
import EventSetupPage from './EventSetupPage'
import ProtectedRoute from '../../components/ProtectedRoute'
import { findErrorToast } from '../../test/errorToasts'

vi.mock('../../utils/api', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }))
vi.mock('@iconify/react', () => ({ Icon: () => null }))
vi.mock('../../utils/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
const birthday = { id: 'birthday-id', type: 'birthday', setupState: 'draft', revision: 0, shared: { title: 'Robin turns ten' }, birthday: { honoreeName: 'Robin' } }
const eventList = { events: [birthday], types: ['wedding', 'birthday'], maxDrafts: 5, legacyWedding: false }
beforeEach(() => {
  localStorage.setItem('token', 'synthetic-token')
  localStorage.setItem('user', JSON.stringify({ id: 'owner', accountMode: 'events' }))
  api.get.mockReset(); api.post.mockReset(); api.put.mockReset()
})
const signup = () => render(<MemoryRouter initialEntries={['/signup']}><Routes><Route path="/signup" element={<IdentitySignupPage />} /><Route path="/events" element={<p>Event selection destination</p>} /></Routes></MemoryRouter>)
const list = () => render(<MemoryRouter initialEntries={['/events']}><Routes><Route path="/events" element={<EventsPage />} /><Route path="/events/:id/setup" element={<p>Setup destination</p>} /><Route path="/admin/login" element={<p>Sign in destination</p>} /></Routes></MemoryRouter>)
const setup = () => render(<RouterProvider router={createMemoryRouter([
  { path: '/events/:id/setup', element: <EventSetupPage /> },
  { path: '/events/:id', element: <EventSetupPage /> },
], { initialEntries: ['/events/birthday-id/setup'] })} />)
async function fillSignup(user) {
  await user.type(screen.getByLabelText('Display name'), 'Pat Organizer')
  await user.type(screen.getByLabelText('Email'), 'pat@example.test')
  await user.type(screen.getByLabelText('Password', { exact: true }), 'Synthetic123!')
  await user.type(screen.getByLabelText('Confirm password'), 'Synthetic123!')
}
test('identity signup requires account fields, never partner names, and routes only to event selection', async () => {
  api.post.mockResolvedValue({ data: { accessToken: 'access', refreshToken: 'refresh', user: { id: 'owner', accountMode: 'events' } } })
  signup(); const user = userEvent.setup(); await fillSignup(user)
  expect(screen.queryByLabelText(/Partner/)).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Create account' }))
  await screen.findByText('Event selection destination')
  expect(api.post).toHaveBeenCalledWith('/accounts/register', { displayName: 'Pat Organizer', email: 'pat@example.test', phone: '', password: 'Synthetic123!' })
  expect(api.post).toHaveBeenCalledTimes(1)
})
test('duplicate registration errors preserve the form without creating an event', async () => {
  api.post.mockRejectedValue({ response: { status: 400, data: { message: 'An account with this email already exists.' } } })
  signup(); const user = userEvent.setup(); await fillSignup(user); await user.click(screen.getByRole('button', { name: 'Create account' }))
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith("We couldn't create your account", expect.objectContaining({ description: 'An account with this email already exists.' })))
  expect(screen.getByLabelText('Display name').value).toBe('Pat Organizer')
})
test('creation retries reuse the persisted key and payload after interruption and remount', async () => {
  api.get.mockResolvedValue({ data: { ...eventList, events: [] } })
  api.post.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ data: { event: birthday } })
  const view = list(); const user = userEvent.setup()
  await screen.findByLabelText('Birthday'); await user.click(screen.getByLabelText('Birthday'))
  await user.type(screen.getByLabelText('Event title'), 'Robin turns ten')
  await user.click(screen.getByRole('button', { name: 'Create draft' }))
  await screen.findByRole('button', { name: 'Retry draft creation' })
  const first = api.post.mock.calls[0]; view.unmount(); list()
  await user.click(await screen.findByRole('button', { name: 'Retry draft creation' }))
  await screen.findByText('Setup destination')
  expect(api.post.mock.calls[1]).toEqual(first)
  expect(first[2].headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
})
test('draft cap disables creation while preserving resume links and honest status', async () => {
  api.get.mockResolvedValue({ data: { ...eventList, events: Array.from({ length: 5 }, (_, i) => ({ ...birthday, id: String(i), shared: { title: `Draft ${i}` } })) } })
  list(); await screen.findByText('5 of 5 unfinished drafts. Each event has its own plan, so a new event never inherits a plan from another event or your original wedding. WhatsApp credits stay on your account.')
  await userEvent.setup().click(screen.getByRole('button', { name: 'Create an event' }))
  expect(screen.getByRole('button', { name: 'Create draft' }).disabled).toBe(true)
  expect(screen.getAllByRole('link', { name: 'Resume setup' })).toHaveLength(5)
  expect(screen.queryByRole('link', { name: /dashboard/i })).toBeNull()
})

test('unmapped legacy owner returns to an existing wedding card rather than first-event onboarding', async () => {
  localStorage.setItem('user', JSON.stringify({ id: 'legacy-owner' }))
  api.get.mockResolvedValue({ data: { ...eventList, events: [], legacyWedding: true } })
  list()
  await screen.findByRole('heading', { name: 'Your events', exact: true })
  expect(screen.getByRole('link', { name: 'Open wedding dashboard' }).getAttribute('href')).toBe('/admin/dashboard')
  expect(screen.queryByRole('heading', { name: 'Your first event' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Create draft' })).toBeNull()
  await userEvent.setup().click(screen.getByRole('button', { name: 'Create an event' }))
  expect(screen.getByRole('heading', { name: 'Start another occasion' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Create draft' })).toBeTruthy()
})
test('birthday draft resumes persisted honoree, saves incomplete setup, and completes to an unpublished summary', async () => {
  let stored = birthday
  api.get.mockImplementation(async () => ({ data: { event: stored } }))
  api.put.mockImplementation(async (_path, payload) => {
    stored = { ...stored, ...payload, setupState: payload.complete ? 'ready' : 'draft', revision: payload.revision + 1 }
    return { data: { event: stored } }
  })
  setup(); const user = userEvent.setup()
  expect((await screen.findByLabelText('Who is the birthday for?')).value).toBe('Robin')
  expect(screen.queryByLabelText('Partner 1 name')).toBeNull()
  await user.type(screen.getByLabelText('Organizer name'), 'Pat')
  await user.click(screen.getByRole('button', { name: 'Save draft' }))
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Draft saved', expect.objectContaining({ description: 'You can return to it later.' })))
  expect(api.put.mock.calls[0][1]).toMatchObject({ revision: 0, complete: false, birthday: { honoreeName: 'Robin', organizerName: 'Pat' } })
  await user.type(screen.getByLabelText('Date'), '2030-05-01')
  // The timezone is a genuine choice: empty until picked, with a visible requirement.
  expect(screen.getByLabelText('Timezone').value).toBe('')
  expect(screen.getByRole('option', { name: 'Choose a timezone' }).selected).toBe(true)
  expect(document.getElementById(screen.getByLabelText('Timezone').getAttribute('aria-describedby')).textContent).toBe('Required to complete setup. Event times are shown in this timezone.')
  await user.selectOptions(screen.getByLabelText('Timezone'), 'Africa/Lagos')
  await user.selectOptions(screen.getByLabelText('Location status'), 'to_be_announced')
  await user.click(screen.getByRole('button', { name: 'Complete setup' }))
  await screen.findByRole('heading', { name: 'Setup complete' })
  expect(screen.getByText(/No paid plan has been applied/)).not.toBeNull()
  expect(screen.queryByRole('link', { name: /dashboard|(?<!WhatsApp )invitations/i })).toBeNull()
})
test('server validation opens errors and focuses the invalid input without losing entered names', async () => {
  api.get.mockResolvedValue({ data: { event: birthday } })
  api.put.mockRejectedValue({ response: { status: 400, data: { message: 'Check details.', fields: [{ path: 'shared.eventDate', message: 'An event date is required.' }] } } })
  setup(); const user = userEvent.setup(); await screen.findByLabelText('Who is the birthday for?')
  await user.click(screen.getByRole('button', { name: 'Complete setup' }))
  await findErrorToast('An event date is required.')
  await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Date')))
  expect(screen.getByLabelText('Who is the birthday for?').value).toBe('Robin')
})
test('wedding setup uses partner fields independently and completed setup URLs remain editable', async () => {
  api.get.mockResolvedValue({ data: { event: { ...birthday, type: 'wedding', birthday: undefined, wedding: { partner1Name: 'Alex', partner2Name: 'Sam' } } } })
  const view = setup(); expect((await screen.findByLabelText('Partner 1 name')).value).toBe('Alex')
  expect(screen.queryByLabelText('Who is the birthday for?')).toBeNull(); view.unmount()
  api.get.mockResolvedValue({ data: { event: { ...birthday, setupState: 'ready', shared: { ...birthday.shared, eventDate: '2030-05-01', timezone: 'Africa/Lagos', locationState: 'to_be_announced' }, birthday: { honoreeName: 'Robin', organizerName: 'Pat' } } } })
  setup(); await screen.findByRole('button', { name: 'Save changes' }); expect(screen.queryByRole('button', { name: 'Complete setup' })).toBeNull()
})
test('new account cannot enter the legacy dashboard through its client guard', async () => {
  render(<MemoryRouter initialEntries={['/admin/dashboard']}><Routes><Route path="/admin/dashboard" element={<ProtectedRoute><p>Legacy tools</p></ProtectedRoute>} /><Route path="/events" element={<p>Event selection destination</p>} /></Routes></MemoryRouter>)
  await screen.findByText('Event selection destination'); expect(screen.queryByText('Legacy tools')).toBeNull()
})

test('returning accounts see completed events before any new-event onboarding', async () => {
  api.get.mockResolvedValue({ data: { ...eventList, events: [{ ...birthday, setupState: 'ready' }, { ...birthday, id: 'draft-id', shared: { title: 'Another occasion' } }] } })
  list()
  await screen.findByRole('heading', { name: 'Your events' })
  expect(screen.getByRole('link', { name: 'Open event' }).getAttribute('href')).toBe('/events/birthday-id')
  expect(screen.getByRole('link', { name: 'Resume setup' }).getAttribute('href')).toBe('/events/draft-id/setup')
  expect(screen.queryByRole('button', { name: 'Create draft' })).toBeNull()
  await userEvent.setup().click(screen.getByRole('button', { name: 'Create an event' }))
  expect(screen.getByRole('button', { name: 'Create draft' })).not.toBeNull()
})

const ALL_TYPES = ['wedding', 'birthday', 'anniversary', 'graduation', 'corporate', 'conference', 'seminar', 'party', 'religious', 'community', 'dinner', 'social', 'custom']
test('creation offers every server category in groups, including Custom', async () => {
  api.get.mockResolvedValue({ data: { ...eventList, events: [], types: ALL_TYPES } })
  api.post.mockResolvedValue({ data: { event: { ...birthday, id: 'corp', type: 'corporate' } } })
  list(); const user = userEvent.setup()
  for (const label of ['Wedding', 'Conference', 'Private dinner', 'Religious gathering', 'Custom event']) expect(await screen.findByLabelText(label)).toBeTruthy()
  for (const group of ['Celebrations', 'Gatherings', 'Professional', 'Something else']) expect(screen.getByText(group)).toBeTruthy()
  await user.click(screen.getByLabelText('Corporate event'))
  await user.type(screen.getByLabelText('Event title'), 'Acme product launch')
  await user.click(screen.getByRole('button', { name: 'Create draft' }))
  await screen.findByText('Setup destination')
  expect(api.post.mock.calls[0][1]).toEqual({ type: 'corporate', shared: { title: 'Acme product launch' } })
})

test('a generic event asks for a host, not wedding or birthday names, and saves an online format', async () => {
  const corporate = { id: 'birthday-id', type: 'corporate', setupState: 'draft', revision: 2, shared: { title: 'Acme launch' } }
  api.get.mockResolvedValue({ data: { event: corporate } })
  api.put.mockResolvedValue({ data: { event: { ...corporate, revision: 3, shared: { ...corporate.shared, format: 'virtual', onlineUrl: 'https://meet.example.com/acme' }, host: { hostName: 'Acme Ltd' } } } })
  setup(); const user = userEvent.setup()
  await screen.findByLabelText('Host name')
  expect(screen.queryByLabelText(/Partner/)).toBeNull(); expect(screen.queryByLabelText(/Who is the birthday for/)).toBeNull(); expect(screen.queryByLabelText('Organizer name')).toBeNull()
  await user.type(screen.getByLabelText('Host name'), 'Acme Ltd')
  await user.click(screen.getByRole('radio', { name: /^Online/ }))
  await user.type(screen.getByLabelText('Online link'), 'https://meet.example.com/acme')
  await user.click(screen.getByRole('button', { name: 'Save draft' }))
  await waitFor(() => expect(api.put).toHaveBeenCalled())
  const body = api.put.mock.calls[0][1]
  expect(body.host).toEqual({ hostName: 'Acme Ltd', honoreeName: '' })
  expect(body.shared).toMatchObject({ title: 'Acme launch', format: 'virtual', onlineUrl: 'https://meet.example.com/acme' })
  expect(body.corporate).toBeUndefined()
})

test('a custom event names its own category', async () => {
  const custom = { id: 'birthday-id', type: 'custom', setupState: 'draft', revision: 0, shared: { title: 'Reunion' } }
  api.get.mockResolvedValue({ data: { event: custom } })
  api.put.mockResolvedValue({ data: { event: { ...custom, revision: 1 } } })
  setup(); const user = userEvent.setup()
  await user.type(await screen.findByLabelText('What kind of event is it?'), 'Class reunion')
  await user.type(screen.getByLabelText('Host name'), 'Class of 2016')
  await user.click(screen.getByRole('button', { name: 'Save draft' }))
  await waitFor(() => expect(api.put).toHaveBeenCalled())
  expect(api.put.mock.calls[0][1].host).toEqual({ hostName: 'Class of 2016', honoreeName: '', customCategory: 'Class reunion' })
})
