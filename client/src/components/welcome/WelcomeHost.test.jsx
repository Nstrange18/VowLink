// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
const session = vi.hoisted(() => ({ value: 'one' }))
vi.mock('../../utils/api', () => ({ default: api }))
vi.mock('../../utils/eventSession', () => ({ eventSessionVersion: () => session.value, subscribeEventSession: () => () => {} }))
import WelcomeHost from './WelcomeHost'
import { automaticToursQuiet, replayWelcomeTour } from './welcomeStore'

function Page() {
  const { pathname } = useLocation()
  return <><p data-testid="path">{pathname}</p>{pathname === '/events' && <button data-tour="welcome-create">Create</button>}<WelcomeHost /></>
}
const visit = path => render(<MemoryRouter initialEntries={[path]}><Page /></MemoryRouter>)
const welcome = () => screen.queryByText('Show me around')
const answer = data => api.get.mockResolvedValue({ data })

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
  Element.prototype.scrollIntoView = vi.fn()
  session.value = 'one'; sessionStorage.clear(); api.get.mockReset(); api.post.mockReset().mockResolvedValue({})
})
afterEach(cleanup)

test('the tour is the person\'s choice, saved once, and starts on the events page', async () => {
  answer({ available: true, show: true, wedding: true })
  visit('/admin/dashboard')
  fireEvent.click(await screen.findByText('Show me around'))
  expect(api.post).toHaveBeenCalledExactlyOnceWith('/accounts/welcome/seen')
  expect(await screen.findByText('Your wedding is right here')).toBeTruthy()
  expect(screen.getByTestId('path').textContent).toBe('/events')
  expect(welcome()).toBeNull()
})
test('"Go to my wedding" skips the tour and keeps other automatic tours quiet', async () => {
  answer({ available: true, show: true, wedding: true })
  visit('/events')
  fireEvent.click(await screen.findByText('Go to my wedding'))
  expect(screen.getByTestId('path').textContent).toBe('/admin/dashboard')
  expect(api.post).toHaveBeenCalledTimes(1)
  expect(automaticToursQuiet()).toBe(true)
  expect(screen.queryByText('Your wedding is right here')).toBeNull()
})
test('people without a wedding get wording for events', async () => {
  answer({ available: true, show: true, wedding: false })
  visit('/events')
  expect(await screen.findByText('Go to my events')).toBeTruthy()
  fireEvent.click(welcome())
  expect(await screen.findByText('Your events are right here')).toBeTruthy()
})
test('someone who has seen it can replay it, and only then', async () => {
  answer({ available: true, show: false, wedding: true })
  visit('/events')
  await waitFor(() => expect(api.get).toHaveBeenCalled())
  expect(welcome()).toBeNull()
  replayWelcomeTour()
  expect(await screen.findByText('Your wedding is right here')).toBeTruthy()
  expect(api.post).not.toHaveBeenCalled()
})
test('it does not interrupt someone in the middle of another page', async () => {
  answer({ available: true, show: true, wedding: true })
  visit('/admin/settings')
  await waitFor(() => expect(api.get).toHaveBeenCalled())
  expect(welcome()).toBeNull()
  expect(automaticToursQuiet()).toBe(false)
})
test.each(['/', '/invite/abc', '/admin/login', '/admin/reset-password/x', '/admin/forgot-password'])('never asks on %s', path => {
  visit(path); expect(api.get).not.toHaveBeenCalled()
})
test('never asks when signed out, and a failed request shows nothing', async () => {
  session.value = ''
  visit('/events'); expect(api.get).not.toHaveBeenCalled(); cleanup()
  session.value = 'one'; api.get.mockRejectedValue(new Error('offline'))
  visit('/events'); await waitFor(() => expect(api.get).toHaveBeenCalled())
  expect(welcome()).toBeNull()
})
