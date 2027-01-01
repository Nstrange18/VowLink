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

test.each([[3, 'Gift commission3'], [0, 'Gift commission']])('the Gift commission tab shows how many gifts are held (%i)', async (held, text) => {
  me = { email: 'money-qa@example.test', roles: [{ key: 'super_admin', label: 'Super Admin' }], permissions: ['payments.read'] }
  api.get.mockImplementation(async (path) => {
    if (path === '/admin/me') return { data: me }
    if (path === '/admin/gifts/held') return { data: { held } }
    if (path === '/admin/gifts') return { data: { enabled: true, mode: 'test', totals: { gifts: 0, giftsNgn: 0, commissionNgn: 0, paystackFeesNgn: 0 }, heldCount: held, byDay: [], byEvent: [], held: [], refunded: [] } }
    throw new Error(`unexpected GET ${path}`)
  })
  mount('/super-admin/payments?view=gifts')
  const tab = await screen.findByRole('button', { name: /Gift commission/ })
  await screen.findByText('No paid gifts in this range.')
  await waitFor(() => expect(tab.textContent.replace(/\s/g, '')).toBe(text.replace(/\s/g, '')))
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
