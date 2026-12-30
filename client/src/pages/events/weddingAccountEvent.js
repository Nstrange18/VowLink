// The original wedding dashboard keeps its details on the account. This reads them in the
// shape every shared design, opening and image download expects, so the same renderer
// draws both dashboards' invitations. Read-only: nothing is written back.
export function weddingEventFromAccount(account = {}) {
  const date = account.weddingDate ? new Date(account.weddingDate) : null
  const eventDate = date && Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : null
  const venueName = String(account.venueName || '').trim(), venue = String(account.venue || '').trim()
  return {
    id: 'original-wedding', type: 'wedding',
    shared: {
      // The couple's names: designs that print a title under the names then leave it out.
      title: [account.partner1Name, account.partner2Name].filter(Boolean).join(' & ') || 'Our wedding', eventDate, startTime: /^\d{2}:\d{2}$/.test(account.weddingTime || '') ? account.weddingTime : '',
      locationState: venueName || venue ? 'specified' : 'to_be_announced', locationName: venueName || venue,
      locationAddress: venueName && venue !== venueName ? venue : '', format: 'physical',
    },
    wedding: { partner1Name: account.partner1Name || '', partner2Name: account.partner2Name || '' },
  }
}
// The design settings a library design renders with on the original dashboard.
export const designSettings = (design, message = '') => ({
  font: 'signature', tone: 'light', layout: 'centered', imagery: 'motif', showDescription: false, artwork: 'refreshed', opening: 'classic',
  message, ...design,
})
