import { expect, test } from 'vitest'
import { eventInvitePath } from './eventInviteLink'

test('only an event guest token is forwarded; wedding slugs stay where they are', () => {
  const token = 'a1'.repeat(24)
  expect(eventInvitePath(`/invite/${token}`)).toBe(`/event-invite/${token}`)
  expect(eventInvitePath(`/invite/${token}/`)).toBe(`/event-invite/${token}`)
  for (const path of ['/invite/ada-and-tobi-x7k2', `/invite/${token}a`, `/event-invite/${token}`, `/invite/${token}/x`, '/']) expect(eventInvitePath(path)).toBeNull()
})
