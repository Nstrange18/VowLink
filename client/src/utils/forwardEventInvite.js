import { eventInvitePath } from './eventInviteLink'

// Runs before anything renders, so the guest never sees the wedding page and
// their personal link never reaches analytics.
const path = eventInvitePath(window.location.pathname)
if (path) window.history.replaceState(null, '', path + window.location.search)
