import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { waitFor } from '@testing-library/react'
import axios from 'axios'
import api from './api'
import { notifyEventSessionChange } from './eventSession'

vi.mock('react-toastify', () => ({ toast: { loading: vi.fn(), dismiss: vi.fn(), error: vi.fn(), update: vi.fn() } }))
const originalAdapter = api.defaults.adapter
let requests
function signIn(owner) {
  localStorage.setItem('token', `${owner}-token`)
  localStorage.setItem('refreshToken', `${owner}-refresh`)
  localStorage.setItem('user', JSON.stringify({ id: owner }))
  notifyEventSessionChange()
}
beforeEach(() => {
  requests = []
  localStorage.clear(); signIn('A')
  api.defaults.adapter = config => new Promise((resolve, reject) => { requests.push({ config, resolve, reject }) })
})
afterEach(() => { api.defaults.adapter = originalAdapter; vi.restoreAllMocks() })
async function unauthorized() {
  const result = api.get('/events/A1').catch(error => error)
  await waitFor(() => expect(requests).toHaveLength(1))
  requests[0].reject({ config: requests[0].config, response: { status: 401 } })
  return { result }
}

test('public workspace requests omit account credentials and never start session refresh', async () => {
  const refresh = vi.spyOn(axios, 'post')
  const result = api.get('/public-events/invitations/example', { skipAuth: true }).catch(error => error)
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(requests[0].config.headers.Authorization).toBeUndefined()
  requests[0].reject({ config: requests[0].config, response: { status: 401 } })
  await result
  expect(refresh).not.toHaveBeenCalled()
  expect(localStorage.getItem('token')).toBe('A-token')
})

test('obsolete 401 never refreshes or clears a different account session', async () => {
  const refresh = vi.spyOn(axios, 'post')
  const result = api.get('/events/A1').catch(error => error)
  await waitFor(() => expect(requests).toHaveLength(1))
  signIn('B')
  requests[0].reject({ config: requests[0].config, response: { status: 401 } })
  await result
  expect(refresh).not.toHaveBeenCalled()
  expect(localStorage.getItem('token')).toBe('B-token')
})

test.each(['success', 'failure'])('obsolete refresh %s cannot overwrite or clear the next session or retry its workspace request', async outcome => {
  let resolve, reject
  const refresh = vi.spyOn(axios, 'post').mockImplementation(() => new Promise((yes, no) => { resolve = yes; reject = no }))
  const { result } = await unauthorized()
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))
  signIn('B')
  if (outcome === 'success') resolve({ data: { accessToken: 'obsolete-A-token' } })
  else reject(new Error('Expired A refresh'))
  await result
  expect(localStorage.getItem('token')).toBe('B-token')
  expect(localStorage.getItem('refreshToken')).toBe('B-refresh')
  expect(requests).toHaveLength(1)
})

test('normal refresh retries with the new access token without replacing session identity', async () => {
  vi.spyOn(axios, 'post').mockResolvedValue({ data: { accessToken: 'renewed-A-token' } })
  const { result } = await unauthorized()
  await waitFor(() => expect(requests).toHaveLength(2))
  expect(requests[1].config.headers.Authorization).toBe('Bearer renewed-A-token')
  expect(requests[1].config.metadata.eventSession).toBe(requests[0].config.metadata.eventSession)
  requests[1].resolve({ status: 200, config: requests[1].config, data: { event: 'A1' } })
  expect((await result).data).toEqual({ event: 'A1' })
  expect(localStorage.getItem('refreshToken')).toBe('A-refresh')
})

test('a new account request waiting on an obsolete refresh retries with its own credentials', async () => {
  let rejectRefresh
  const refresh = vi.spyOn(axios, 'post').mockImplementation(() => new Promise((_resolve, reject) => { rejectRefresh = reject }))
  const { result: oldResult } = await unauthorized()
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))
  signIn('B')
  const newResult = api.get('/events/B1').catch(error => error)
  await waitFor(() => expect(requests).toHaveLength(2))
  requests[1].reject({ config: requests[1].config, response: { status: 401 } })
  // Let the interceptor queue this request before settling the old refresh.
  await new Promise(resolve => setTimeout(resolve, 0))
  rejectRefresh(new Error('Expired A refresh'))
  await oldResult
  await waitFor(() => expect(requests).toHaveLength(3))
  expect(requests[2].config.url).toBe('/events/B1')
  expect(requests[2].config.headers.Authorization).toBe('Bearer B-token')
  requests[2].resolve({ status: 200, config: requests[2].config, data: { event: 'B1' } })
  expect((await newResult).data.event).toBe('B1')
  expect(localStorage.getItem('token')).toBe('B-token')
})
