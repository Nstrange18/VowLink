import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import IdentitySignupPage from '../../pages/events/IdentitySignupPage'
import AdminLoginPage from '../../pages/admin/AdminLoginPage'
import AdminForgotPasswordPage from '../../pages/admin/AdminForgotPasswordPage'
import AdminResetPasswordPage from '../../pages/admin/AdminResetPasswordPage'
import api from '../../utils/api'
import { toast } from '../../utils/toast'

vi.mock('../../utils/api', () => ({ default: { post: vi.fn() } }))
vi.mock('@iconify/react', () => ({ Icon: () => null }))
vi.mock('../../utils/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
beforeEach(() => { localStorage.clear(); api.post.mockReset(); toast.error.mockReset() })
function page(path = '/admin/login') {
  return render(<MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/signup" element={<IdentitySignupPage />} />
    <Route path="/admin/login" element={<AdminLoginPage />} />
    <Route path="/admin/forgot-password" element={<AdminForgotPasswordPage />} />
    <Route path="/admin/reset-password/:token" element={<AdminResetPasswordPage />} />
    <Route path="/events" element={<p>Your events destination</p>} />
    <Route path="/admin/dashboard" element={<p>Existing wedding destination</p>} />
    <Route path="/super-admin" element={<p>Platform destination</p>} />
  </Routes></MemoryRouter>)
}
async function credentials(user) {
  await user.type(screen.getByLabelText('Email'), 'local-auth@example.test')
  await user.type(screen.getByLabelText('Password', { exact: true }), 'SyntheticOnly123!')
}

test.each(['/signup', '/admin/login'])('%s uses the transparent VowLink logo, one heading, and keyboard accessible password control', async path => {
  page(path); const user = userEvent.setup()
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  expect(screen.getByRole('link', { name: 'VowLink home' }).querySelector('img').getAttribute('src')).toBe('/vowlink-mark.png')
  expect(screen.getByRole('link', { name: 'VowLink home' }).textContent).toContain('VowLink')
  expect(document.querySelector('.event-monogram')).toBeNull()
  const password = screen.getByLabelText('Password', { exact: true })
  await user.type(password, 'Retained text')
  const control = screen.getByRole('button', { name: 'Show password', exact: true })
  control.focus(); await user.keyboard('{Enter}')
  expect(password.type).toBe('text'); expect(password.value).toBe('Retained text')
  expect(screen.getByRole('button', { name: 'Hide password', exact: true }).getAttribute('aria-pressed')).toBe('true')
  await user.keyboard(' '); expect(password.type).toBe('password')
  expect(api.post).not.toHaveBeenCalled()
})

test('signup mismatch retains fields, focuses confirmation, and each visibility control is independent', async () => {
  page('/signup'); const user = userEvent.setup()
  await user.type(screen.getByLabelText('Display name'), 'Local Organizer')
  await credentials(user)
  const confirmation = screen.getByLabelText('Confirm password')
  await user.type(confirmation, 'Different123!')
  await user.click(screen.getByRole('button', { name: 'Show confirm password' }))
  expect(confirmation.type).toBe('text')
  expect(screen.getByLabelText('Password', { exact: true }).type).toBe('password')
  await user.click(screen.getByRole('button', { name: 'Create account' }))
  expect(screen.getByText('Passwords do not match.')).toBeTruthy()
  expect(toast.error).toHaveBeenCalledWith('Passwords do not match', expect.objectContaining({ description: 'Type the same password in both fields.' }))
  expect(document.activeElement).toBe(confirmation)
  expect(screen.getByLabelText('Display name').value).toBe('Local Organizer')
  expect(api.post).not.toHaveBeenCalled()
})

test('signup preserves identity-only payload and prevents duplicate submits during a pending request', async () => {
  let resolve
  api.post.mockReturnValue(new Promise(yes => { resolve = yes }))
  page('/signup'); const user = userEvent.setup()
  await user.type(screen.getByLabelText('Display name'), 'Local Organizer'); await credentials(user)
  await user.type(screen.getByLabelText('Confirm password'), 'SyntheticOnly123!')
  const form = screen.getByRole('button', { name: 'Create account' }).closest('form')
  fireEvent.submit(form); fireEvent.submit(form)
  expect(api.post).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('button', { name: 'Creating account…' }).disabled).toBe(true)
  expect(api.post.mock.calls[0][1]).toEqual({ displayName: 'Local Organizer', email: 'local-auth@example.test', phone: '', password: 'SyntheticOnly123!' })
  await act(async () => { resolve({ data: { accessToken: 'synthetic-access', refreshToken: 'synthetic-refresh', user: { id: 'local', accountMode: 'events' } } }) })
  await screen.findByText('Your events destination')
})

test('sign-in validates and focuses errors, retains credentials after failure, and keeps password reset available', async () => {
  page(); const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
  await waitFor(() => expect(screen.getByLabelText('Email').getAttribute('aria-invalid')).toBe('true'))
  expect(document.activeElement).toBe(screen.getByLabelText('Email'))
  expect(api.post).not.toHaveBeenCalled()
  expect(screen.getByRole('link', { name: 'Forgot password?' }).getAttribute('href')).toBe('/admin/forgot-password')
  api.post.mockRejectedValue({ response: { status: 404, data: { message: 'Account does not exist.' } } })
  await credentials(user); await user.click(screen.getByRole('button', { name: 'Sign in' }))
  // Unknown email and wrong password read the same, so the popup never reveals who has an account.
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Incorrect email or password', expect.objectContaining({ description: 'Check your login details and try again.' })))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByLabelText('Email').value).toBe('local-auth@example.test')
  expect(screen.getByRole('button', { name: 'Sign in' }).disabled).toBe(false)
})

test.each([
  [{ id: 'events-owner', role: 'user', accountMode: 'events' }, 'Your events destination'],
  [{ id: 'legacy-owner', role: 'user' }, 'Your events destination'],
  [{ id: 'platform', role: 'admin', email: 'platform-admin-qa@example.test', adminPermissions: ['overview.read'] }, 'Platform destination'],
  [{ id: 'old-owner-email', role: 'admin', email: 'nwubachukwuemelie@gmail.com' }, 'Your events destination'],
])('sign-in preserves session and redirect for %j', async (account, destination) => {
  let resolve
  api.post.mockReturnValue(new Promise(yes => { resolve = yes }))
  page(); const user = userEvent.setup(); await credentials(user)
  const form = screen.getByRole('button', { name: 'Sign in' }).closest('form')
  fireEvent.submit(form); fireEvent.submit(form)
  await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1))
  expect(screen.getByRole('button', { name: 'Signing in…' }).disabled).toBe(true)
  await act(async () => { resolve({ data: { accessToken: 'local-access', refreshToken: 'local-refresh', user: account } }) })
  await screen.findByText(destination)
  expect(localStorage.getItem('token')).toBe('local-access')
  expect(JSON.parse(localStorage.getItem('user'))).toEqual(account)
})

test('password recovery uses the branded layout, validates, and confirms without revealing whether the account exists', async () => {
  const user = userEvent.setup()
  api.post.mockResolvedValue({ data: {} })
  page('/admin/forgot-password')
  expect(screen.getByRole('heading', { level: 1, name: 'Reset your password' })).toBeTruthy()
  expect(screen.getByRole('link', { name: 'VowLink home' }).querySelector('img').getAttribute('src')).toBe('/vowlink-mark.png')
  await user.click(screen.getByRole('button', { name: 'Send reset link' }))
  expect(api.post).not.toHaveBeenCalled()
  await user.type(screen.getByLabelText('Email'), 'guest@example.com')
  await user.click(screen.getByRole('button', { name: 'Send reset link' }))
  expect(await screen.findByText(/If an account exists for guest@example.com/)).toBeTruthy()
  expect(api.post).toHaveBeenCalledWith('/auth/forgot-password', { email: 'guest@example.com' })
})

test('reset password checks the confirmation and shows an expired-link error popup', async () => {
  const user = userEvent.setup()
  api.post.mockRejectedValue({ response: { status: 400, data: { message: 'Reset link is invalid or has expired.' } } })
  page('/admin/reset-password/abc123')
  await user.type(screen.getByLabelText('New password'), 'secret123')
  await user.type(screen.getByLabelText('Confirm new password'), 'different')
  await user.click(screen.getByRole('button', { name: 'Reset password' }))
  expect(await screen.findByText("Passwords don't match")).toBeTruthy()
  expect(api.post).not.toHaveBeenCalled()
  await user.clear(screen.getByLabelText('Confirm new password'))
  await user.type(screen.getByLabelText('Confirm new password'), 'secret123')
  await user.click(screen.getByRole('button', { name: 'Reset password' }))
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith("We couldn't reset your password", expect.objectContaining({ description: 'Reset link is invalid or has expired.' })))
  expect(api.post).toHaveBeenCalledWith('/auth/reset-password/abc123', { password: 'secret123' })
})
