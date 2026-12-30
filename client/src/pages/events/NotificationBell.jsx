import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'

// Pages remount the header, so the last count is kept for the same account to
// avoid the badge blinking out on every navigation.
let last = { account: '', unread: 0 }
const account = () => localStorage.getItem('token') || ''
const EVERY = 60000
export const notificationsChanged = () => window.dispatchEvent(new Event('vowlink:notifications'))

// Header bell with the number of unread notifications. A failed check stays
// quiet: the bell still works as a link.
export default function NotificationBell() {
  const { pathname } = useLocation()
  const [unread, setUnread] = useState(() => (last.account === account() ? last.unread : 0))
  useEffect(() => {
    let active = true
    const check = () => {
      if (document.visibilityState === 'hidden') return
      const who = account()
      api.get('/notifications/count')?.then?.(response => {
        const count = response?.data?.unread
        if (!active || who !== account() || !Number.isInteger(count)) return
        last = { account: who, unread: count }; setUnread(count)
      }).catch(() => {})
    }
    check()
    const timer = setInterval(check, EVERY)
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('vowlink:notifications', check)
    return () => { active = false; clearInterval(timer); window.removeEventListener('focus', check); document.removeEventListener('visibilitychange', check); window.removeEventListener('vowlink:notifications', check) }
  }, [])
  return <Link to="/notifications" className="hdr-icon-btn hdr-bell" aria-current={pathname === '/notifications' ? 'page' : undefined} aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}>
    <Icon icon="lucide:bell" aria-hidden="true" />
    {unread > 0 && <span key={unread} className="hdr-bell-count" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}
  </Link>
}
