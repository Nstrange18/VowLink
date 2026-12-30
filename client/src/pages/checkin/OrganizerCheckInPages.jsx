import { useMemo } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import api from '../../utils/api'
import CheckInMode from '../../components/checkin/CheckInMode'

// Organizer check-in mode for both dashboards. Each adapter maps its dashboard's existing
// check-in endpoints onto the shared screen; no separate check-in system is involved.
const signedIn = () => Boolean(localStorage.getItem('token'))

// ---- Your events: /events/:id/check-in-mode ----
const eventGuest = guest => guest && ({ id: guest.id, guestName: guest.guestName, category: guest.category, allowedGuests: guest.allowedGuests,
  confirmedGuests: guest.confirmedGuests, response: guest.response, checkedIn: guest.checkedIn, checkedInAt: guest.checkedInAt,
  checkedInVia: guest.checkedInVia === 'owner' ? 'organizer' : guest.checkedInVia === 'pin' ? 'usher' : null, tableName: guest.tableName || '' })

export function EventCheckInModePage() {
  const { id } = useParams()
  const adapter = useMemo(() => ({
    tokenPath: 'event-check-in',
    exitTo: `/events/${id}/check-in`,
    exitLabel: 'Back to dashboard',
    async load({ query, status }) {
      const { data } = await api.get(`/events/${id}/check-in`, { params: { q: query || undefined, status } })
      // Plus and Pro organizers can search and check in by hand, as on the dashboard; staffMode (Pro) adds seating.
      return { title: data.event?.title, search: true, staffMode: data.staffMode, guests: data.guests.map(eventGuest),
        totals: { ...data.totals, byOrganizer: data.totals.byOwner } }
    },
    async scan(token) {
      // Sent with the organizer's session; `event` makes the server refuse another event's pass.
      const { data } = await api.post(`/public-events/check-in/${token}`, { event: id })
      let tableName = ''
      try { tableName = (await api.get(`/public-events/check-in/${token}`)).data.guest?.tableName || '' } catch { /* seating is optional */ }
      return { ...data, guest: { ...eventGuest(data.guest), tableName } }
    },
    async check(guest) { const { data } = await api.post(`/events/${id}/check-in/${guest.id}`); return { ...data, guest: eventGuest({ ...data.guest, id: guest.id, tableName: guest.tableName }) } },
    async undo(guest) { return (await api.post(`/events/${id}/check-in/${guest.id}/undo`)).data },
  }), [id])
  if (!signedIn()) return <Navigate to="/admin/login" replace />
  return <CheckInMode adapter={adapter} />
}

// ---- Original wedding: /check-in/organizer ----
const weddingGuest = invitation => invitation && ({ id: invitation._id, guestName: invitation.guestName, category: invitation.category,
  allowedGuests: invitation.allowedGuests || 1, confirmedGuests: invitation.confirmedGuests || 0,
  response: invitation.confirmedGuests > 0 ? 'Yes' : invitation.hasRSVPed ? 'No' : null, checkedIn: invitation.checkedIn, checkedInAt: invitation.checkedInAt,
  checkedInVia: invitation.checkedInVia === 'couple' ? 'organizer' : invitation.checkedInVia === 'pin' ? 'usher' : null,
  tableName: invitation.tableName || '', seatNumber: invitation.seatNumber || null })

export function WeddingCheckInModePage() {
  const adapter = useMemo(() => {
    const wedding = { eventId: '' }
    return {
      tokenPath: 'check-in',
      exitTo: '/admin/invitations',
      exitLabel: 'Back to dashboard',
      async load({ query, status }) {
        const { data } = await api.get('/invitations/check-in/organizer/summary')
        wedding.eventId = data.eventId
        const guests = data.search ? (await api.post('/invitations/check-in/staff/search', { eventId: wedding.eventId, query, status })).data.invitations.map(weddingGuest) : undefined
        return { title: data.title, search: Boolean(data.search), staffMode: data.staffMode, guests, totals: data.totals && { ...data.totals, byOrganizer: data.totals.byCouple } }
      },
      async scan(token) { const { data } = await api.post(`/invitations/check-in/${token}`, { eventId: wedding.eventId || undefined }); return { ...data, guest: weddingGuest(data.invitation) } },
      async check(guest) { const { data } = await api.post(`/invitations/check-in/staff/${guest.id}`, {}); return { ...data, guest: weddingGuest(data.invitation) } },
      async undo(guest) { return (await api.patch(`/invitations/check-in/staff/${guest.id}/undo`, {})).data },
    }
  }, [])
  if (!signedIn()) return <Navigate to="/admin/login" replace />
  return <CheckInMode adapter={adapter} />
}
