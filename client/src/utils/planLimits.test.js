import { describe, expect, test } from 'vitest'
import { getInvitationAllowance } from './planLimits'

const links = (n, size = 1) => Array.from({ length: n }, () => ({ allowedGuests: size }))

describe('original wedding allowance: whichever is bigger (D3)', () => {
  test('Classic keeps one link of any size, or up to 20 guests across links', () => {
    const classic = { tier: 'free' }
    expect(getInvitationAllowance(classic, links(1, 30))).toMatchObject({ atLimit: true, overLimit: false, used: 1, limit: 1, unit: 'invitation link' })
    expect(getInvitationAllowance(classic, links(1, 2))).toMatchObject({ atLimit: false, used: 2, limit: 20, unit: 'guests' })
    expect(getInvitationAllowance(classic, links(10, 2))).toMatchObject({ atLimit: true, overLimit: false })
    expect(getInvitationAllowance(classic, links(3, 8)).overLimit).toBe(true)
  })
  test('plus-ones count, and people-counted accounts only count people', () => {
    expect(getInvitationAllowance({ tier: 'free', plusOnePolicy: 'plus_one_allowed' }, links(5, 3)).people).toBe(20)
    expect(getInvitationAllowance({ tier: 'free', planLimitModel: 'people' }, links(1, 30))).toMatchObject({ atLimit: true, overLimit: true })
  })
  test('Plus and Pro keep their limits', () => {
    expect(getInvitationAllowance({ tier: 'plus' }, links(99)).atLimit).toBe(false)
    expect(getInvitationAllowance({ tier: 'plus' }, links(100)).atLimit).toBe(true)
    expect(getInvitationAllowance({ tier: 'unpaid' }, []).atLimit).toBe(false)
  })
})

test('guest CSV import and export are on every paid plan, not on an account without a plan', async () => {
  const { canBulkImport, canExportGuests } = await import('./planLimits')
  for (const tier of ['free', 'plus', 'pro']) { expect(canBulkImport(tier)).toBe(true); expect(canExportGuests(tier)).toBe(true) }
  expect(canBulkImport('unpaid')).toBe(false); expect(canExportGuests(undefined)).toBe(false)
})
