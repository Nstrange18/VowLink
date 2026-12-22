import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import EventAccountPage from './EventAccountPage'
import api from '../../utils/api'

vi.mock('../../utils/api', () => ({ default: { delete: vi.fn(), get: vi.fn() } }))
vi.mock('@iconify/react', () => ({ Icon: () => null }))
vi.mock('./EventShell', () => ({ default: ({ title, description, children }) => <main><h1>{title}</h1><p>{description}</p>{children}</main> }))

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.setItem('token', 'A-token'); localStorage.setItem('refreshToken', 'A-refresh')
  localStorage.setItem('user', JSON.stringify({ id: 'A', accountMode: 'events', email: 'organizer@example.test' }))
})
const open = async () => {
  const user = userEvent.setup()
  render(<MemoryRouter><EventAccountPage /></MemoryRouter>)
  await user.type(screen.getByLabelText('Enter your password to confirm'), 'synthetic-password')
  await user.click(screen.getByRole('button', { name: 'Delete my account' }))
  return { user, dialog: await screen.findByRole('alertdialog') }
}

test('nothing is deleted when the warning is dismissed', async () => {
  const { user, dialog } = await open()
  await user.click(within(dialog).getByRole('button', { name: 'Keep my account' }))
  expect(api.delete).not.toHaveBeenCalled()
  expect(localStorage.getItem('token')).toBe('A-token')
})

test('a wrong password keeps the account and the session', async () => {
  api.delete.mockRejectedValue({ response: { status: 400, data: { message: 'Incorrect password. Account deletion canceled.' } } })
  const { user, dialog } = await open()
  await user.click(within(dialog).getByRole('button', { name: 'Delete my account' }))
  expect(await screen.findByText('Incorrect password. Account deletion canceled.')).toBeTruthy()
  expect(localStorage.getItem('token')).toBe('A-token')
})

test('confirming deletes the account, ends the session and says so', async () => {
  api.delete.mockResolvedValue({ data: {} })
  const { user, dialog } = await open()
  await user.click(within(dialog).getByRole('button', { name: 'Delete my account' }))
  expect(await screen.findByRole('heading', { name: 'Your account has been deleted' })).toBeTruthy()
  expect(api.delete).toHaveBeenCalledWith('/accounts', { data: { confirmPassword: 'synthetic-password' } })
  expect(localStorage.getItem('token')).toBeNull()
  expect(localStorage.getItem('user')).toBeNull()
})
