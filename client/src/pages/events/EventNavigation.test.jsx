import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import EventSetupPage from './EventSetupPage'
import EventsPage from './EventsPage'
import AdminLoginPage from '../admin/AdminLoginPage'
import api from '../../utils/api'
import { toast } from '../../utils/toast'
import { findErrorToast, errorToastText, pressErrorToastAction } from '../../test/errorToasts'

vi.mock('../../utils/api', () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }))
vi.mock('@iconify/react', () => ({ Icon: () => null }))
vi.mock('../../utils/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
const saved = title => waitFor(() => expect(toast.success).toHaveBeenCalledWith(title, expect.anything()))
const A1 = { id: 'A1', type: 'wedding', setupState: 'draft', revision: 0, shared: { title: 'Wedding A1' }, wedding: { partner1Name: 'Alex', partner2Name: 'Sam' } }
const A2 = { id: 'A2', type: 'birthday', setupState: 'draft', revision: 0, shared: { title: 'Birthday A2' }, birthday: { honoreeName: 'Robin', organizerName: 'Pat' } }
const list = { events: [A1, A2], types: ['wedding', 'birthday'], maxDrafts: 5, legacyWedding: false }
function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
beforeEach(() => {
  localStorage.setItem('token', 'A-token'); localStorage.setItem('refreshToken', 'A-refresh')
  localStorage.setItem('user', JSON.stringify({ id: 'A', accountMode: 'events' }))
  vi.resetAllMocks()
  api.get.mockImplementation(path => Promise.resolve({ data: path === '/events' ? list : { event: path.includes('A2') ? A2 : A1 } }))
  api.put.mockImplementation(async (_path, values) => ({ data: { event: { ...A1, ...values, revision: values.revision + 1 } } }))
})
function mount(path = '/events/A1/setup') {
  const router = createMemoryRouter([
    { path: '/events', element: <EventsPage /> },
    { path: '/events/:id/setup', element: <EventSetupPage /> },
    { path: '/events/:id', element: <EventSetupPage /> },
    { path: '/admin/login', element: <AdminLoginPage /> },
  ], { initialEntries: ['/events', path], initialIndex: 1 })
  render(<RouterProvider router={router} />)
  return router
}
async function edit(user) {
  const field = await screen.findByLabelText('Partner 1 name')
  await user.clear(field); await user.type(field, 'Changed Alex')
  return field
}
async function leave(router, path = '/events/A2/setup') {
  // Programmatic router navigation skips a user's normal blur/change. Commit
  // that change in an awaited scope before the modal moves focus in an effect.
  await act(async () => { const field = document.activeElement; field.blur(); field.focus() })
  await act(async () => { await router.navigate(path) })
  return screen.findByRole('dialog', { name: 'Leave this setup?' })
}
async function settle(request, event = { ...A1, revision: 1 }) {
  await act(async () => { request.resolve({ data: { event } }) })
}

test('Stay and Escape preserve edits; Discard leaves without a write and restores focus on Stay', async () => {
  const router = mount(); const user = userEvent.setup(); const field = await edit(user)
  field.focus(); let dialog = await leave(router)
  expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Stay' }))
  await user.click(within(dialog).getByRole('button', { name: 'Stay' }))
  expect(router.state.location.pathname).toBe('/events/A1/setup')
  expect(field.value).toBe('Changed Alex'); expect(document.activeElement).toBe(field)
  dialog = await leave(router)
  await act(async () => { fireEvent(dialog, new Event('cancel', { cancelable: true })) })
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(field.value).toBe('Changed Alex')
  dialog = await leave(router)
  await user.click(within(dialog).getByRole('button', { name: 'Discard changes' }))
  await screen.findByLabelText('Who is the birthday for?')
  expect(api.put).not.toHaveBeenCalled()
})

test('Save draft and leave waits for success, keeps the origin ID/revision, and blocks duplicate clicks', async () => {
  const pending = deferred(); api.put.mockReturnValue(pending.promise)
  const router = mount(); const user = userEvent.setup(); await edit(user)
  const dialog = await leave(router)
  const action = within(dialog).getByRole('button', { name: 'Save draft and leave' })
  await user.dblClick(action)
  expect(api.put).toHaveBeenCalledTimes(1)
  expect(api.put.mock.calls[0][0]).toBe('/events/A1/setup')
  expect(api.put.mock.calls[0][1]).toMatchObject({ complete: false, revision: 0, wedding: { partner1Name: 'Changed Alex' } })
  expect(router.state.location.pathname).toBe('/events/A1/setup')
  expect(screen.getByLabelText('Partner 1 name').matches(':disabled')).toBe(true)
  await settle(pending)
  await screen.findByLabelText('Who is the birthday for?')
  expect(router.state.location.pathname).toBe('/events/A2/setup')
})

test.each([
  ['validation', { response: { status: 400, data: { message: 'Check details.', fields: [{ path: 'shared.timezone', message: 'Invalid timezone.' }] } } }, 'Check details.'],
  ['conflict', { response: { status: 409, data: { message: 'This event changed elsewhere. Reload before saving.' } } }, 'This event changed elsewhere.'],
  ['network', new Error('Offline'), 'Save interrupted.'],
])('%s failure prevents leaving and retains editable values for retry', async (_kind, failure, message) => {
  api.put.mockRejectedValueOnce(failure)
  const router = mount(); const user = userEvent.setup(); await edit(user)
  const dialog = await leave(router)
  await user.click(within(dialog).getByRole('button', { name: 'Save draft and leave' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(errorToastText()).toContain(message)
  expect(screen.getByLabelText('Partner 1 name').value).toBe('Changed Alex')
  expect(screen.getByRole('group', { name: 'Event setup details' }).disabled).toBe(false)
  expect(router.state.location.pathname).toBe('/events/A1/setup')
  if (_kind === 'validation') expect(document.activeElement).toBe(screen.getByLabelText('Timezone'))
  const retry = await leave(router)
  await user.click(within(retry).getByRole('button', { name: 'Save draft and leave' }))
  await screen.findByLabelText('Who is the birthday for?')
  expect(api.put).toHaveBeenCalledTimes(2)
})

test('native required-field validation also prevents Save draft and leave', async () => {
  const router = mount(); const user = userEvent.setup(); await edit(user)
  await user.clear(screen.getByLabelText('Event title'))
  const dialog = await leave(router)
  await user.click(within(dialog).getByRole('button', { name: 'Save draft and leave' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(document.activeElement).toBe(screen.getByLabelText('Event title'))
  expect(screen.getByLabelText('Partner 1 name').value).toBe('Changed Alex')
  expect(api.put).not.toHaveBeenCalled()
})

test('a pending normal save is reused by Save draft and leave', async () => {
  const pending = deferred(); api.put.mockReturnValue(pending.promise)
  const router = mount(); const user = userEvent.setup(); await edit(user)
  await user.click(screen.getByRole('button', { name: 'Save draft', exact: true }))
  const dialog = await leave(router)
  expect(within(dialog).getByRole('button', { name: 'Discard changes' }).disabled).toBe(true)
  await user.click(within(dialog).getByRole('button', { name: 'Save draft and leave' }))
  expect(api.put).toHaveBeenCalledTimes(1)
  await settle(pending)
  await screen.findByLabelText('Who is the birthday for?')
  expect(api.put).toHaveBeenCalledTimes(1)
})

test('Stay cancels pending leave intent while allowing the existing save to finish', async () => {
  const pending = deferred(); api.put.mockReturnValue(pending.promise)
  const router = mount(); const user = userEvent.setup(); await edit(user)
  const dialog = await leave(router)
  await user.click(within(dialog).getByRole('button', { name: 'Save draft and leave' }))
  await user.click(within(dialog).getByRole('button', { name: 'Stay' }))
  await settle(pending)
  await saved('Draft saved')
  expect(router.state.location.pathname).toBe('/events/A1/setup')
  await act(async () => { await router.navigate('/events/A2/setup') })
  await screen.findByLabelText('Who is the birthday for?')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(api.put).toHaveBeenCalledTimes(1)
})

test('a save that finishes before the navigation choice is not submitted again', async () => {
  const pending = deferred(); api.put.mockReturnValue(pending.promise)
  const router = mount(); const user = userEvent.setup(); await edit(user)
  await user.click(screen.getByRole('button', { name: 'Save draft', exact: true }))
  const dialog = await leave(router)
  await settle(pending)
  await within(dialog).findByText('Your changes are saved. You can leave or stay here.')
  await user.click(within(dialog).getByRole('button', { name: 'Save draft and leave' }))
  await screen.findByLabelText('Who is the birthday for?')
  expect(api.put).toHaveBeenCalledTimes(1)
})

test('a failed pending save of unchanged values requires a successful retry before leaving', async () => {
  const pending = deferred(); api.put.mockReturnValueOnce(pending.promise)
  const router = mount(); const user = userEvent.setup()
  await screen.findByLabelText('Partner 1 name')
  await user.click(screen.getByRole('button', { name: 'Save draft', exact: true }))
  const dialog = await leave(router)
  await act(async () => { pending.reject(new Error('Offline')) })
  await within(dialog).findByText('The save did not finish. Your entered details are still here.')
  api.put.mockRejectedValueOnce(new Error('Still offline'))
  await user.click(within(dialog).getByRole('button', { name: 'Save draft and leave' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(api.put).toHaveBeenCalledTimes(2)
  expect(router.state.location.pathname).toBe('/events/A1/setup')
  expect(screen.getByLabelText('Partner 1 name').value).toBe('Alex')
})

test('an account change during save-and-leave cannot proceed to the obsolete destination', async () => {
  const pending = deferred(); api.put.mockReturnValueOnce(pending.promise)
  const router = mount(); const user = userEvent.setup(); await edit(user)
  const dialog = await leave(router)
  await user.click(within(dialog).getByRole('button', { name: 'Save draft and leave' }))
  api.get.mockRejectedValue({ response: { status: 404, data: { message: 'Event not found.' } } })
  await act(async () => {
    localStorage.setItem('user', JSON.stringify({ id: 'B', accountMode: 'events' }))
    localStorage.setItem('refreshToken', 'B-refresh')
    window.dispatchEvent(new StorageEvent('storage', { key: 'user' }))
  })
  await findErrorToast('Event not found.')
  await settle(pending)
  expect(router.state.location.pathname).toBe('/events/A1/setup')
  expect(toast.success).not.toHaveBeenCalled()
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('browser Back can discard edits without submitting', async () => {
  const router = mount(); const user = userEvent.setup(); await edit(user)
  const dialog = await leave(router, -1)
  await user.click(within(dialog).getByRole('button', { name: 'Discard changes' }))
  await screen.findByRole('heading', { name: 'Your events' })
  expect(api.put).not.toHaveBeenCalled()
})

test('browser Back supports Stay and successful save before proceeding to the prior entry', async () => {
  const router = mount(); const user = userEvent.setup(); await edit(user)
  let dialog = await leave(router, -1)
  await user.click(within(dialog).getByRole('button', { name: 'Stay' }))
  expect(router.state.location.pathname).toBe('/events/A1/setup')
  dialog = await leave(router, -1)
  await user.click(within(dialog).getByRole('button', { name: 'Save draft and leave' }))
  await screen.findByRole('heading', { name: 'Your events' })
  expect(router.state.location.pathname).toBe('/events')
})

test('refresh warning is attached only while dirty or pending, including exact reversion', async () => {
  const router = mount(); const user = userEvent.setup(); const field = await edit(user)
  function warned() {
    const unload = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(unload); return unload.defaultPrevented
  }
  expect(warned()).toBe(true)
  await user.clear(field); await user.type(field, 'Alex')
  expect(warned()).toBe(false)
  const pending = deferred(); api.put.mockReturnValue(pending.promise)
  await user.click(screen.getByRole('button', { name: 'Save draft', exact: true }))
  expect(warned()).toBe(true)
  await settle(pending)
  expect(warned()).toBe(false)
  expect(router.state.location.pathname).toBe('/events/A1/setup')
})

test('event switcher lists owned events, restores focus, and uses the same navigation guard', async () => {
  mount(); const user = userEvent.setup(); await edit(user)
  const trigger = screen.getByRole('button', { name: /Switch event/ })
  await user.click(trigger)
  const panel = await screen.findByRole('region', { name: 'Switch event' })
  const current = await within(panel).findByRole('link', { name: /Wedding A1/ })
  expect(current.getAttribute('aria-current')).toBe('true')
  expect(within(panel).getAllByRole('link').map(link => link.getAttribute('href'))).toEqual(['/events/A1/setup', '/events/A2/setup', '/events'])
  await user.click(within(panel).getByRole('link', { name: /Birthday A2/ }))
  const dialog = await screen.findByRole('dialog')
  await user.click(within(dialog).getByRole('button', { name: 'Stay' }))
  expect(document.activeElement).toBe(trigger)
  expect(screen.getByLabelText('Partner 1 name').value).toBe('Changed Alex')
  await user.click(trigger)
  await user.click(await screen.findByRole('link', { name: /Birthday A2/ }))
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Discard changes' }))
  await screen.findByLabelText('Who is the birthday for?')
})

test('sign-out retains the session on Stay and clears it only after an approved transition', async () => {
  mount(); const user = userEvent.setup(); await edit(user)
  await user.click(screen.getByRole('button', { name: /Account menu/ }))
  await user.click(screen.getByRole('button', { name: 'Sign out' }))
  await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Sign out' }))
  let dialog = await screen.findByRole('dialog')
  expect(localStorage.getItem('token')).toBe('A-token')
  await user.click(within(dialog).getByRole('button', { name: 'Stay' }))
  expect(localStorage.getItem('token')).toBe('A-token')
  await user.click(screen.getByRole('button', { name: /Account menu/ }))
  await user.click(screen.getByRole('button', { name: 'Sign out' }))
  await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Sign out' }))
  dialog = await screen.findByRole('dialog')
  await user.click(within(dialog).getByRole('button', { name: 'Save draft and leave' }))
  await screen.findByRole('heading', { name: 'Welcome back' })
  expect(localStorage.getItem('token')).toBeNull()
})

test('sign-out asks first, and staying signed in keeps the session', async () => {
  mount(); const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: /Account menu/ }))
  await user.click(screen.getByRole('button', { name: 'Sign out' }))
  const warning = await screen.findByRole('alertdialog', { name: 'Sign out of VowLink?' })
  await user.click(within(warning).getByRole('button', { name: 'Stay signed in' }))
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(localStorage.getItem('token')).toBe('A-token')
})

test('conflict reload also requires an explicit discard and reloads the saved data', async () => {
  api.put.mockRejectedValue({ response: { status: 409, data: { message: 'Changed elsewhere.' } } })
  mount(); const user = userEvent.setup(); await edit(user)
  await user.click(screen.getByRole('button', { name: 'Save draft', exact: true }))
  await findErrorToast('Changed elsewhere.')
  act(() => pressErrorToastAction())
  const dialog = await screen.findByRole('dialog')
  await user.click(within(dialog).getByRole('button', { name: 'Discard changes' }))
  await waitFor(() => expect(screen.getByLabelText('Partner 1 name').value).toBe('Alex'))
})

function completed(type, id = 'A1') {
  return { ...(type === 'wedding' ? A1 : A2), id, type, setupState: 'ready', revision: 3,
    shared: { title: `${type} completed`, eventDate: '2030-06-01', timezone: 'Africa/Lagos', locationState: 'to_be_announced' } }
}
function persistedEvents(...events) {
  const store = new Map(events.map(event => [event.id, structuredClone(event)]))
  api.get.mockImplementation(async path => ({ data: path === '/events' ? { ...list, events: [...store.values()] } : { event: structuredClone(store.get(path.split('/')[2])) } }))
  api.put.mockImplementation(async (path, values) => {
    const event = store.get(path.split('/')[2])
    const updated = { ...event, shared: values.shared, [event.type]: values[event.type], revision: event.revision + 1 }
    store.set(event.id, updated)
    return { data: { event: structuredClone(updated) } }
  })
  return store
}

test.each(['wedding', 'birthday'])('completed %s edits persist through overview, return and a fresh load without changing type/state', async type => {
  const store = persistedEvents(completed(type))
  const router = mount('/events/A1'); const user = userEvent.setup()
  await user.click(await screen.findByRole('link', { name: 'Edit event details' }))
  const label = type === 'wedding' ? 'Partner 1 name' : 'Who is the birthday for?'
  const field = await screen.findByLabelText(label)
  expect(screen.getByLabelText('Date').value).toBe('2030-06-01')
  expect(screen.getByLabelText('Timezone').value).toBe('Africa/Lagos')
  expect(screen.getByLabelText('Location status').value).toBe('to_be_announced')
  expect(screen.queryByRole('button', { name: 'Save draft', exact: true })).toBeNull()
  await user.clear(field); await user.type(field, 'Updated person')
  await user.click(screen.getByRole('button', { name: 'Save changes', exact: true }))
  await saved('Changes saved')
  expect(screen.getByRole('region', { name: 'Save event details' }).textContent).toContain('All changes saved')
  expect(api.put.mock.calls[0][1]).toMatchObject({ complete: true, revision: 3, [type]: type === 'wedding' ? { partner1Name: 'Updated person', partner2Name: 'Sam' } : { honoreeName: 'Updated person', organizerName: 'Pat' } })
  expect(api.put.mock.calls[0][1].type).toBeUndefined()
  expect(store.get('A1')).toMatchObject({ setupState: 'ready', type, revision: 4 })
  await act(async () => { await router.navigate('/events/A1') })
  await screen.findByRole('heading', { name: type === 'wedding' ? 'Updated person & Sam' : 'Celebrating Updated person' })
  await user.click(screen.getByRole('link', { name: 'Edit event details' }))
  expect((await screen.findByLabelText(label)).value).toBe('Updated person')
  expect(router.state.location.pathname).toBe('/events/A1/setup')
})

test('completed leave/Back Stay and Discard preserve the saved overview and reset transient edits', async () => {
  persistedEvents(completed('wedding'))
  const router = mount('/events/A1'); const user = userEvent.setup()
  await user.click(await screen.findByRole('link', { name: 'Edit event details' }))
  await edit(user)
  expect(screen.getByRole('region', { name: 'Save event details' }).textContent).toContain('Unsaved changes')
  await user.click(within(await leave(router, '/events/A1')).getByRole('button', { name: 'Stay' }))
  expect(screen.getByLabelText('Partner 1 name').value).toBe('Changed Alex')
  const dialog = await leave(router, -1)
  await user.click(within(dialog).getByRole('button', { name: 'Discard changes' }))
  await screen.findByRole('heading', { name: 'Alex & Sam' })
  await user.click(screen.getByRole('link', { name: 'Edit event details' }))
  expect((await screen.findByLabelText('Partner 1 name')).value).toBe('Alex')
  expect(api.put).not.toHaveBeenCalled()
})

test.each([
  ['validation', { response: { status: 400, data: { message: 'Names are required.', fields: [{ path: 'wedding.partner1Name', message: 'Partner name required.' }] } } }],
  ['conflict', { response: { status: 409, data: { message: 'This event changed elsewhere.' } } }],
  ['network', new Error('Offline')],
])('completed %s failure retains edits and prevents save-and-leave', async (_kind, failure) => {
  const store = persistedEvents(completed('wedding'), completed('birthday', 'A2'))
  api.put.mockRejectedValueOnce(failure)
  const router = mount(); const user = userEvent.setup(); await edit(user)
  const dialog = await leave(router, '/events/A2')
  expect(within(dialog).queryByRole('button', { name: 'Save draft and leave' })).toBeNull()
  await user.click(within(dialog).getByRole('button', { name: 'Save changes and leave' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getByLabelText('Partner 1 name').value).toBe('Changed Alex')
  expect(router.state.location.pathname).toBe('/events/A1/setup')
  expect(store.get('A1').revision).toBe(3)
  expect(api.put.mock.calls[0][1].complete).toBe(true)
  const retry = await leave(router, '/events/A2')
  await user.click(within(retry).getByRole('button', { name: 'Save changes and leave' }))
  await screen.findByRole('heading', { name: 'Celebrating Robin' })
  expect(store.get('A1').wedding.partner1Name).toBe('Changed Alex')
  expect(screen.queryByText('Changed Alex')).toBeNull()
})

test('completed pending Save changes is reused by Save changes and leave without duplicate writes', async () => {
  persistedEvents(completed('wedding'), completed('birthday', 'A2'))
  const pending = deferred(); api.put.mockReturnValueOnce(pending.promise)
  const router = mount(); const user = userEvent.setup(); await edit(user)
  await user.click(screen.getByRole('button', { name: 'Save changes', exact: true }))
  const dialog = await leave(router, '/events/A2')
  expect(within(dialog).getByRole('button', { name: 'Discard changes' }).disabled).toBe(true)
  await user.dblClick(within(dialog).getByRole('button', { name: 'Save changes and leave' }))
  expect(api.put).toHaveBeenCalledTimes(1)
  await settle(pending, { ...completed('wedding'), revision: 4 })
  await screen.findByRole('heading', { name: 'Celebrating Robin' })
  expect(api.put).toHaveBeenCalledTimes(1)
})
