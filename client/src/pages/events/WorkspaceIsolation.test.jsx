import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import EventSetupPage from './EventSetupPage'
import EventsPage from './EventsPage'
import api from '../../utils/api'
import { notifyEventSessionChange } from '../../utils/eventSession'
import { findErrorToast } from '../../test/errorToasts'
import { toast } from '../../utils/toast'
vi.mock('../../utils/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() } }))

vi.mock('../../utils/api', () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }))
vi.mock('@iconify/react', () => ({ Icon: () => null }))
// The bell makes its own request; these tests script the order of page requests.
vi.mock('./NotificationBell', () => ({ default: () => null, notificationsChanged: () => {} }))
const A1 = { id: 'A1', type: 'wedding', setupState: 'draft', revision: 0, shared: { title: 'Wedding A1' }, wedding: { partner1Name: 'Alex', partner2Name: 'Sam' } }
const A2 = { id: 'A2', type: 'birthday', setupState: 'draft', revision: 0, shared: { title: 'Birthday A2' }, birthday: { honoreeName: 'Robin', organizerName: 'Pat' } }
function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
function session(owner = 'A') {
  localStorage.setItem('token', `${owner}-token`)
  localStorage.setItem('refreshToken', `${owner}-refresh`)
  localStorage.setItem('user', JSON.stringify({ id: owner, accountMode: 'events' }))
  notifyEventSessionChange()
}
function mount(path = '/events/A1/setup') {
  const router = createMemoryRouter([
    { path: '/events/:id/setup', element: <EventSetupPage /> },
    { path: '/events/:id', element: <EventSetupPage /> },
    { path: '/events', element: <EventsPage /> },
    { path: '/admin/login', element: <p>Sign in destination</p> },
  ], { initialEntries: [path] })
  const view = render(<RouterProvider router={router} />)
  router.unmountView = () => { view.unmount(); router.dispose() }
  return router
}
const go = async (router, path) => {
  // A real navigation click commits blur/change before modal focus moves.
  await act(async () => { const field = document.activeElement; field.blur(); field.focus() })
  await act(async () => { await router.navigate(path) })
  // These isolation cases intentionally abandon edits; navigation choices have
  // their own suite. Never bypass the guard for a save still in progress.
  if (screen.queryByRole('dialog')) await userEvent.setup().click(screen.getByRole('button', { name: 'Discard changes' }))
}
const finish = async (request, event) => { await act(async () => { request.resolve({ data: { event } }) }) }

test.each(['pageshow', 'focus', 'visibilitychange'])('restored tab reauthorizes on %s after a missed account storage event', async eventName => {
  api.get.mockResolvedValueOnce({ data: { event: A1 } }).mockRejectedValue({ response: { data: { message: 'Event not found.' } } })
  mount()
  await screen.findByLabelText('Partner 1 name')
  // No storage event/notify: model a browser page suspended during sign-in.
  await act(async () => {
    localStorage.setItem('token', 'B-token'); localStorage.setItem('refreshToken', 'B-refresh')
    localStorage.setItem('user', JSON.stringify({ id: 'B', accountMode: 'events' }))
    ;(eventName === 'visibilitychange' ? document : window).dispatchEvent(new Event(eventName))
  })
  await findErrorToast('Event not found.')
  expect(screen.queryByLabelText('Partner 1 name')).toBeNull()
  expect(screen.queryByRole('heading', { name: 'Wedding A1' })).toBeNull()
  expect(api.get).toHaveBeenCalledTimes(2)
})
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); session()
  vi.resetAllMocks()
})

test('rapid A1/A2/A1 navigation ignores obsolete fetches, including a previous visit to the same ID', async () => {
  const first = deferred(), second = deferred(), latest = deferred()
  api.get.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise).mockReturnValueOnce(latest.promise)
  const router = mount()
  await go(router, '/events/A2/setup')
  await go(router, '/events/A1/setup')
  await finish(latest, { ...A1, wedding: { partner1Name: 'Latest', partner2Name: 'Saved' } })
  expect((await screen.findByLabelText('Partner 1 name')).value).toBe('Latest')
  await finish(second, A2); await finish(first, A1)
  expect(screen.getByLabelText('Partner 1 name').value).toBe('Latest')
  expect(screen.queryByLabelText('Who is the birthday for?')).toBeNull()
})

test.each(['success', 'conflict'])('obsolete save %s after unmount cannot replace A2, focus its fields, or populate a later A1 visit', async outcome => {
  const pending = deferred()
  api.get.mockImplementation(path => Promise.resolve({ data: { event: path.includes('A2') ? A2 : A1 } }))
  api.put.mockReturnValue(pending.promise)
  let router = mount(); const user = userEvent.setup()
  await screen.findByLabelText('Partner 1 name')
  await user.click(screen.getByRole('button', { name: 'Save draft' }))
  act(() => router.unmountView())
  router = mount('/events/A2/setup')
  const birthday = await screen.findByLabelText('Who is the birthday for?')
  birthday.focus()
  await act(async () => {
    if (outcome === 'success') pending.resolve({ data: { event: { ...A1, shared: { title: 'Obsolete save' }, revision: 1 } } })
    else pending.reject({ response: { data: { message: 'Old conflict', fields: [{ path: 'wedding.partner1Name', message: 'Old error' }] } } })
  })
  expect(screen.getByLabelText('Who is the birthday for?').value).toBe('Robin')
  expect(document.activeElement).toBe(birthday)
  expect(screen.queryByText(/Old conflict|Old error|Obsolete save|Draft saved/)).toBeNull()
  expect(screen.getByRole('button', { name: 'Save draft' }).disabled).toBe(false)
  await go(router, '/events/A1/setup')
  expect((await screen.findByLabelText('Partner 1 name')).value).toBe('Alex')
  expect(screen.queryByText(/Draft saved|Old conflict/)).toBeNull()
})

test.each(['fetch', 'save'])('pending %s is discarded on cross-tab logout', async operation => {
  const pending = deferred()
  api.get.mockReturnValue(operation === 'fetch' ? pending.promise : Promise.resolve({ data: { event: A1 } }))
  api.put.mockReturnValue(pending.promise)
  mount()
  if (operation === 'save') {
    await screen.findByLabelText('Partner 1 name')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Save draft' }))
  }
  act(() => { localStorage.clear(); window.dispatchEvent(new StorageEvent('storage', { key: 'token' })) })
  await screen.findByText('Sign in destination')
  await finish(pending, A1)
  expect(screen.queryByLabelText('Partner 1 name')).toBeNull()
  expect(screen.queryByText(/Draft saved/)).toBeNull()
})

test.each(['fetch', 'save'])('account change reauthorizes the same URL; old %s cannot expose A1', async operation => {
  const pending = deferred()
  api.get.mockReturnValueOnce(operation === 'fetch' ? pending.promise : Promise.resolve({ data: { event: A1 } }))
    .mockRejectedValueOnce({ response: { status: 404, data: { message: 'Event not found.' } } })
  api.put.mockReturnValue(pending.promise)
  mount()
  if (operation === 'save') {
    await screen.findByLabelText('Partner 1 name')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Save draft' }))
  }
  act(() => {
    localStorage.setItem('token', 'B-token'); localStorage.setItem('refreshToken', 'B-refresh')
    localStorage.setItem('user', JSON.stringify({ id: 'B', accountMode: 'events' }))
    window.dispatchEvent(new StorageEvent('storage', { key: 'user' }))
  })
  await findErrorToast('Event not found.')
  await finish(pending, A1)
  expect(screen.queryByLabelText('Partner 1 name')).toBeNull()
  expect(screen.queryByText(/Draft saved/)).toBeNull()
  expect(api.get).toHaveBeenCalledTimes(2)
})

test('foreign B1 denial never renders a workspace, and access-token refresh keeps unsaved edits', async () => {
  api.get.mockResolvedValueOnce({ data: { event: A1 } }).mockRejectedValueOnce({ response: { status: 404, data: { message: 'Event not found.' } } })
  const router = mount(); const user = userEvent.setup()
  const input = await screen.findByLabelText('Partner 1 name')
  await user.type(input, ' unsaved')
  await act(async () => { localStorage.setItem('token', 'refreshed-A-token'); window.dispatchEvent(new StorageEvent('storage', { key: 'token' })) })
  expect(input.value).toBe('Alex unsaved')
  expect(api.get).toHaveBeenCalledTimes(1)
  await go(router, '/events/B1/setup')
  await findErrorToast('Event not found.')
  expect(screen.queryByLabelText('Partner 1 name')).toBeNull()
})

test('obsolete account event-list response cannot populate the next account screen', async () => {
  const pending = deferred()
  api.get.mockReturnValueOnce(pending.promise).mockResolvedValueOnce({ data: { events: [], types: ['wedding', 'birthday'], maxDrafts: 5 } })
  mount('/events'); act(() => session('B'))
  await screen.findByRole('heading', { name: 'Your first event' })
  await act(async () => { pending.resolve({ data: { events: [A1], types: ['wedding'], maxDrafts: 5 } }) })
  expect(screen.queryByText('Wedding A1')).toBeNull()
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Your first event' })).not.toBeNull())
})

test('workspace changes reset validation, saved status, location selection and unsaved inputs', async () => {
  api.get.mockImplementation(path => Promise.resolve({ data: { event: path.includes('A2') ? A2 : A1 } }))
  api.put.mockRejectedValueOnce({ response: { data: { message: 'A1 validation', fields: [{ path: 'shared.eventDate', message: 'A1 date required' }] } } })
    .mockResolvedValueOnce({ data: { event: { ...A1, revision: 1 } } })
  const router = mount(); const user = userEvent.setup()
  await screen.findByLabelText('Partner 1 name')
  await user.selectOptions(screen.getByLabelText('Location status'), 'specified')
  await user.type(screen.getByLabelText('Location name'), 'Unsaved A1 venue')
  await user.click(screen.getByRole('button', { name: 'Complete setup' }))
  await findErrorToast('A1 date required')
  await go(router, '/events/A2/setup')
  await screen.findByLabelText('Who is the birthday for?')
  expect(toast.dismiss).toHaveBeenCalled()
  expect(screen.getByLabelText('Location status').value).toBe('')
  expect(screen.getByLabelText('Location name').value).toBe('')
  await go(router, '/events/A1/setup')
  await screen.findByLabelText('Partner 1 name')
  await user.click(screen.getByRole('button', { name: 'Save draft' }))
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Draft saved', expect.objectContaining({ description: 'You can return to it later.' })))
  await go(router, '/events/A2/setup')
  await screen.findByLabelText('Who is the birthday for?')
  expect(toast.success).toHaveBeenCalledTimes(1)
})

test('late draft creation cannot navigate or alter retry storage after a legacy _id account changes', async () => {
  localStorage.setItem('user', JSON.stringify({ _id: 'legacy-A' })); notifyEventSessionChange()
  const pending = deferred()
  api.get.mockResolvedValue({ data: { events: [], types: ['wedding', 'birthday'], maxDrafts: 5 } })
  api.post.mockReturnValue(pending.promise)
  const router = mount('/events'); const user = userEvent.setup()
  await user.click(await screen.findByLabelText('Birthday'))
  await user.type(screen.getByLabelText('Event title'), 'A draft')
  await user.click(screen.getByRole('button', { name: 'Create draft' }))
  expect(sessionStorage.getItem('event-creation-attempt:legacy-A')).not.toBeNull()
  const retryB = JSON.stringify({ key: 'B-retry', input: { type: 'birthday', shared: { title: 'B draft' } } })
  sessionStorage.setItem('event-creation-attempt:B', retryB)
  act(() => session('B'))
  await screen.findByRole('button', { name: 'Retry draft creation' })
  await finish(pending, A1)
  expect(router.state.location.pathname).toBe('/events')
  expect(screen.getByLabelText('Event title').value).toBe('B draft')
  expect(sessionStorage.getItem('event-creation-attempt:B')).toBe(retryB)
  expect(sessionStorage.getItem('event-creation-attempt:legacy-A')).not.toBeNull()
})
