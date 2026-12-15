// Organizer-facing lifecycle labels (Milestone 6). The server derives the state.
export const LIFECYCLE_CHIPS = {
  postponed: ['Postponed', 'is-warning', 'lucide:calendar-clock'],
  cancelled: ['Cancelled', 'is-danger', 'lucide:calendar-x'],
  completed: ['Completed', 'is-quiet', 'lucide:calendar-check'],
  archived: ['Archived', 'is-quiet', 'lucide:archive'],
}
// Postponed with no new date yet: no countdown, no date shown as if it still stands.
export const dateTba = lifecycle => lifecycle?.state === 'postponed' && Boolean(lifecycle?.dateToBeAnnounced)
// Events that are not "coming up", whatever their stored date says.
export const notUpcoming = lifecycle => ['cancelled', 'archived', 'completed'].includes(lifecycle?.state) || dateTba(lifecycle)
export const lifecycleChip = lifecycle => LIFECYCLE_CHIPS[lifecycle?.state] || null
export const longDate = value => value ? new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : '—'
