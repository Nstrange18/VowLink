import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, RouterProvider, Routes, createMemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import api from '../../utils/api'
import PublicEventInvitationPage from './PublicEventInvitationPage'
import EventInvitationBuilder from './EventInvitationBuilder'
import NotificationBell, { notificationsChanged } from './NotificationBell'
import { EventScopeContext } from './eventScope'
import { startInstant } from './eventTime'
import { shouldPlayOpening } from './invitationOpenings'

vi.mock('../../utils/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() } }))
vi.mock('../../utils/api', () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }))
vi.mock('@iconify/react', () => ({ Icon: () => null }))

const TOKEN = 'a'.repeat(48)
const settings = { template: 'summit', accent: '#6d4ae0', message: 'Join us.', published: true, font: 'modern', layout: 'left', imagery: 'geometric', tone: 'dark', showDescription: true, photoPlacement: 'banner', opening: 'classic', rsvpDeadline: null }
const event = { id: 'e1', type: 'custom', shared: { title: 'DevMeet Techies', eventDate: '2031-01-10', startTime: '18:00', timezone: 'Africa/Lagos', format: 'physical', locationState: 'specified', locationName: 'Grand Ballroom' }, host: { hostName: 'Nwuba Allen' }, revision: 1 }
const invitation = (over = {}, response = null) => ({ event, settings: { ...settings, ...over }, guest: { guestName: 'Amaka', allowedGuests: 2, greeting: 'Dear Amaka,', customMessage: '' }, response, closed: false, lifecycle: null, content: null, entry: null })
const show = data => {
  api.get.mockResolvedValue({ data })
  return render(<MemoryRouter initialEntries={[`/event-invite/${TOKEN}`]}><Routes><Route path="/event-invite/:token" element={<PublicEventInvitationPage />} /></Routes></MemoryRouter>)
}
const motion = reduced => { window.matchMedia = query => ({ matches: reduced && query.includes('reduce'), addEventListener() {}, removeEventListener() {} }) }
const original = window.matchMedia
beforeEach(() => {
  sessionStorage.clear(); motion(false)
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.clearAllMocks(); window.matchMedia = original })
const opening = () => screen.queryByRole('dialog', { name: 'Your invitation' })

test('the envelope waits for the guest, then opens once per visit', async () => {
  const view = show(invitation())
  const envelope = await screen.findByRole('button', { name: 'Open your invitation to DevMeet Techies' })
  await waitFor(() => expect(document.activeElement).toBe(envelope))
  // The invitation is already there, behind the envelope and out of reach until it opens.
  expect(view.container.querySelector('.invite-experience').hasAttribute('inert')).toBe(true)
  fireEvent.click(envelope)
  await waitFor(() => expect(opening()).toBeNull(), { timeout: 4000 })
  expect(view.container.querySelector('.invite-experience').hasAttribute('inert')).toBe(false)
  expect(JSON.stringify(sessionStorage)).not.toContain(TOKEN)
  cleanup(); show(invitation())
  await screen.findByRole('button', { name: 'RSVP' })
  expect(opening()).toBeNull()
})
test.each(['classic', 'modern', 'digital'])('%s can be skipped by button and by Escape', async kind => {
  show(invitation({ opening: kind }))
  fireEvent.click(await screen.findByRole('button', { name: /Skip to invitation/ }))
  await waitFor(() => expect(opening()).toBeNull(), { timeout: 1500 })
  cleanup(); sessionStorage.clear(); show(invitation({ opening: kind }))
  fireEvent.keyDown(await screen.findByRole('dialog', { name: 'Your invitation' }), { key: 'Escape' })
  await waitFor(() => expect(opening()).toBeNull(), { timeout: 1500 })
})
test('the digital reveal finishes by itself', async () => {
  show(invitation({ opening: 'digital' }))
  await screen.findByRole('dialog', { name: 'Your invitation' })
  await waitFor(() => expect(opening()).toBeNull(), { timeout: 4500 })
})
test('no opening for direct, older saved designs, reduced motion, event news or arrival day', () => {
  const ask = over => shouldPlayOpening({ settings, token: TOKEN, lifecycle: null, response: null, days: 5, ...over })
  expect(ask({})).toBe(true)
  expect(ask({ settings: { ...settings, opening: 'direct' } })).toBe(false)
  expect(ask({ settings: { ...settings, opening: undefined } })).toBe(false)
  expect(ask({ lifecycle: { state: 'cancelled', notice: 'Cancelled' } })).toBe(false)
  expect(ask({ response: { attending: 'Yes' }, days: 0 })).toBe(false)
  motion(true); expect(ask({})).toBe(false)
})
test('the organizer chooses, previews and saves an opening', async () => {
  api.put.mockResolvedValue({ data: {} })
  const element = <EventScopeContext.Provider value={() => true}><EventInvitationBuilder initial={{ event, settings: { ...settings, opening: 'direct' }, suggestedOpening: 'digital', publicationEnabled: true, counts: {}, features: {} }} /></EventScopeContext.Provider>
  render(<RouterProvider router={createMemoryRouter([{ path: '/', element }])} />)
  expect(screen.getByRole('radio', { name: 'Direct Open' }).checked).toBe(true)
  expect(screen.queryByRole('button', { name: 'Preview opening' })).toBeNull()
  fireEvent.click(screen.getByRole('radio', { name: 'Digital Reveal' }))
  fireEvent.click(screen.getByRole('button', { name: 'Preview opening' }))
  expect(screen.getByRole('dialog', { name: 'Guest preview' })).toBeTruthy()
  expect(opening()).toBeTruthy()
  fireEvent.click(screen.getByText('Close preview'))
  expect(sessionStorage.length).toBe(0)
  fireEvent.click(screen.getAllByRole('button', { name: /^Save/ })[0])
  await waitFor(() => expect(api.put).toHaveBeenCalled())
  expect(api.put.mock.calls[0][1].opening).toBe('digital')
})
test('the countdown uses the event timezone, including clock changes', () => {
  expect(startInstant({ eventDate: '2031-01-10', startTime: '18:00', timezone: 'Africa/Lagos' })).toBe('2031-01-10T17:00:00.000Z')
  expect(startInstant({ eventDate: '2027-07-01', startTime: '09:30', timezone: 'Europe/London' })).toBe('2027-07-01T08:30:00.000Z')
  expect(startInstant({ eventDate: '2027-07-01', timezone: 'Europe/London' })).toBeUndefined()
  expect(startInstant({ eventDate: '2027-07-01', startTime: '09:30', timezone: 'Not/AZone' })).toBeUndefined()
})
test('the bell shows the unread count and refreshes when something is read', async () => {
  localStorage.setItem('token', 'bell-account')
  api.get.mockResolvedValue({ data: { unread: 3 } })
  render(<MemoryRouter><NotificationBell /></MemoryRouter>)
  expect(await screen.findByRole('link', { name: 'Notifications, 3 unread' })).toBeTruthy()
  api.get.mockResolvedValue({ data: { unread: 0 } })
  await act(async () => notificationsChanged())
  expect(await screen.findByRole('link', { name: 'Notifications' })).toBeTruthy()
  api.get.mockRejectedValue(new Error('offline'))
  await act(async () => notificationsChanged())
  expect(screen.getByRole('link', { name: 'Notifications' })).toBeTruthy()
  localStorage.removeItem('token')
})
