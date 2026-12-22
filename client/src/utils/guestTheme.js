// The starting light or dark theme for a guest page, as on original weddings: the guest's own
// saved choice for that invitation wins; otherwise the organizer's default (dark, light or
// match the device). Blank means no default, so the page keeps the guest's usual theme.
export const GUEST_THEME_PREFIX = 'vowlink_guest_theme_'

export const savedGuestTheme = (key) => {
  try {
    const saved = localStorage.getItem(`${GUEST_THEME_PREFIX}${key}`)
    return saved === 'light' || saved === 'dark' ? saved : null
  } catch { return null }
}

export const resolveGuestTheme = (preference) => {
  if (preference === 'light' || preference === 'dark') return preference
  if (preference === 'system') return window.matchMedia?.('(prefers-color-scheme: light)')?.matches ? 'light' : 'dark'
  return null
}
