// Narrow internal allowlist; never accept an arbitrary redirect URL.
export function authDestination(value) {
  return typeof value === 'string' && /^\/(?:events(?:\/|$)|admin\/(?:dashboard|settings|templates|invitations|guests|rsvps)(?:\/|$))/.test(value) && !value.includes('\\') && ![...value].some(char => char.charCodeAt(0) < 32) ? value : '/events'
}
