import { afterEach, expect, test } from 'vitest'
import { resolveGuestTheme, savedGuestTheme } from './guestTheme'

afterEach(() => localStorage.clear())

test("the organizer's default resolves to a theme; blank keeps the guest's own", () => {
  expect(resolveGuestTheme('light')).toBe('light')
  expect(resolveGuestTheme('dark')).toBe('dark')
  expect(['light', 'dark']).toContain(resolveGuestTheme('system'))
  expect(resolveGuestTheme(null)).toBeNull()
})

test("a guest's own saved choice for that invitation is found first", () => {
  expect(savedGuestTheme('tok')).toBeNull()
  localStorage.setItem('vowlink_guest_theme_tok', 'light')
  expect(savedGuestTheme('tok')).toBe('light')
})
