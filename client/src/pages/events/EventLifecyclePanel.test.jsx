import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import EventLifecyclePanel from './EventLifecyclePanel'
import { EventScopeContext } from './eventScope'
import api from '../../utils/api'
import { toast } from '../../utils/toast'

vi.mock('../../utils/api', () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() } }))
vi.mock('@iconify/react', () => ({ Icon: () => null }))
vi.mock('../../utils/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }))

// Synthetic answers shaped like GET /api/events/:id/lifecycle.
const policy = { archiveAfterDays: 30, guestDataAfterDays: 90, mediaAfterDays: 180, deletionEnabled: false }
const overview = lifecycle => ({ title: 'Synthetic meetup', revision: 4, data: { guests: 12, responses: 9, photos: 2 }, lifecycle: { policy, ...lifecycle } })
let current
beforeEach(() => {
  vi.resetAllMocks()
  current = overview({ state: 'published', scheduleStatus: 'active', endedAt: null })
  api.get.mockImplementation(async path => { if (path === '/events/W1/lifecycle') return { data: current }; throw new Error(`unexpected GET ${path}`) })
})
const mount = () => render(<MemoryRouter><EventScopeContext.Provider value={() => true}><EventLifecyclePanel id="W1" /></EventScopeContext.Provider></MemoryRouter>)

test('a live event can be postponed with the date to be announced, sending the revision', async () => {
  api.put.mockResolvedValue({ data: { revision: 5, lifecycle: { policy, state: 'postponed' } } })
  mount()
  expect(await screen.findByText('Guest links are live and replies are open.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Archive now' })).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Postpone' }))
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText(/Choose the new date/)).toBeTruthy()
  expect(api.put).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('switch', { name: /New date to be announced/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/events/W1/lifecycle/status', { revision: 4, status: 'postponed', dateToBeAnnounced: true, note: '' }))
  expect(toast.success).toHaveBeenCalledWith('Event postponed')
})

test('cancelling asks first, and keeping the event changes nothing', async () => {
  mount()
  await userEvent.click(await screen.findByRole('button', { name: 'Cancel event' }))
  expect(await screen.findByText('Cancel this event?')).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Keep event' }))
  expect(api.put).not.toHaveBeenCalled()
})

test('an archived event shows its retention timeline, dry-run note and can be restored', async () => {
  current = overview({ state: 'archived', endedAt: '2026-10-01T23:00:00.000Z', archiveAt: '2026-10-31T23:00:00.000Z', archivedAt: '2026-11-01T00:00:00.000Z', guestDataAt: '2026-12-30T23:00:00.000Z', mediaAt: '2027-03-30T23:00:00.000Z' })
  api.post.mockResolvedValue({ data: { revision: 5, lifecycle: { policy, state: 'completed' } } })
  mount()
  expect(await screen.findByText(/Guest links are closed and the event is read-only/)).toBeTruthy()
  expect(screen.getByText('Guest details removed')).toBeTruthy()
  expect(screen.getByText(/Removal is not switched on yet/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Postpone' })).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Restore event' }))
  expect(await screen.findByText("Restore this event?")).toBeTruthy()
  await userEvent.click(screen.getAllByRole("button", { name: "Restore event" }).at(-1))
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/events/W1/lifecycle/restore'))
})

test('early deletion is a request to the VowLink team and can be withdrawn', async () => {
  api.post.mockResolvedValue({ data: { revision: 5, lifecycle: { policy, state: 'published', deletionRequestedAt: '2026-12-14T10:00:00.000Z' } } })
  mount()
  await userEvent.click(await screen.findByRole('button', { name: 'Ask for early deletion' }))
  expect(screen.getByText(/Payment receipts are kept because the law requires it/)).toBeTruthy()
  await userEvent.type(screen.getByRole('textbox', { name: /Anything we should know/ }), 'Synthetic request')
  await userEvent.click(screen.getByRole('button', { name: 'Send request' }))
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/events/W1/lifecycle/deletion-request', { note: 'Synthetic request' }))
})
