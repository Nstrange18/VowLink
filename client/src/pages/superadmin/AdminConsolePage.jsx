import { useContext, useEffect, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import AuthenticatedEventBoundary from '../events/AuthenticatedEventBoundary'
import EventShell from '../events/EventShell'
import { DrawerCloseContext } from '../events/EventNavigation'
import { useEventScope } from '../events/eventScope'
import { LoadFailed } from '../events/EventUi'
import OverviewSection from './OverviewSection'
import UsersSection from './UsersSection'
import EventsSection from './EventsSection'
import VendorsSection from './VendorsSection'
import ModerationSection from './ModerationSection'
import PaymentsSection from './PaymentsSection'
import { PlatformSection, NotificationsSection, AuditSection } from './OperationsSection'
import '../events/eventStudio.css'
import '../vendors/vendors.css'
import './superAdmin.css'

// Super Admin control centre (Milestone 5). The server decides access on every
// request; this page asks the server who you are and only hides links your
// role cannot use.
const SECTIONS = [
  { group: 'Business', items: [
    ['overview', 'Overview', 'lucide:layout-dashboard', 'overview.read'],
    ['users', 'Users and organizers', 'lucide:users', 'users.read'],
    ['events', 'Events', 'lucide:calendar-heart', 'events.read'],
    ['vendors', 'Vendors', 'lucide:store', 'vendors.read'],
    ['payments', 'Payments', 'lucide:receipt', 'payments.read'],
  ] },
  { group: 'Trust and safety', items: [
    ['moderation', 'Moderation', 'lucide:flag', 'moderation.manage'],
    ['audit', 'Audit log', 'lucide:scroll-text', 'audit.read'],
  ] },
  { group: 'Operations', items: [
    ['notifications', 'Notifications', 'lucide:bell', 'notifications.manage'],
    ['platform', 'Platform', 'lucide:server-cog', 'platform.read'],
  ] },
]
const PERMISSION_FOR = Object.fromEntries(SECTIONS.flatMap(g => g.items.map(([key, , , permission]) => [key, permission])))

export default function AdminConsolePage() {
  return <AuthenticatedEventBoundary workspaceId="super-admin"><Console /></AuthenticatedEventBoundary>
}

function ConsoleNav({ section, permissions, me }) {
  const onNavigate = useContext(DrawerCloseContext) || undefined
  return <>
    {SECTIONS.map(group => {
      const items = group.items.filter(([, , , permission]) => permissions.includes(permission))
      if (!items.length) return null
      return <section key={group.group} className="nav-group" aria-label={group.group}><h2>{group.group}</h2>
        <ul>{items.map(([key, name, icon]) => <li key={key}><Link to={key === 'overview' ? '/super-admin' : `/super-admin/${key}`} aria-current={section === key ? 'page' : undefined} onClick={onNavigate}>
          <Icon icon={icon} aria-hidden="true" className="nav-icon" /><span className="nav-text"><span>{name}</span></span></Link></li>)}</ul></section>
    })}
    {permissions.includes('legacy.manage') && <section className="nav-group" aria-label="Original tools"><h2>Original tools</h2><ul>
      <li><Link to="/super-admin/dashboard" onClick={onNavigate}><Icon icon="lucide:heart" aria-hidden="true" className="nav-icon" /><span className="nav-text"><span>Original wedding admin</span></span></Link></li></ul></section>}
    <p className="sa-nav-me"><Icon icon="lucide:shield-check" aria-hidden="true" /><span>{me.roles.map(r => r.label).join(', ')}<small>{me.email}</small></span></p>
  </>
}

function Console() {
  const isCurrent = useEventScope()
  const { section: raw, id } = useParams()
  const section = raw || 'overview'
  const [me, setMe] = useState(null)
  const [state, setState] = useState('checking')
  useEffect(() => {
    let active = true
    api.get('/admin/me').then(response => { if (active && isCurrent()) { setMe(response.data); setState('ok') } })
      .catch(error => { if (active && isCurrent()) setState(error.response?.status === 403 ? 'denied' : 'error') })
    return () => { active = false }
  }, [isCurrent])
  if (state === 'denied') return <EventShell eyebrow="VowLink team" title="Admins only" description="This area is for VowLink staff. Your events and vendor workspace are in the account menu." workspace="admin"><Link className="btn" to="/events">Back to your events</Link></EventShell>
  if (state === 'error') return <EventShell bare workspace="admin" title="Super Admin"><LoadFailed title="Could not check your access" retry={() => window.location.reload()} /></EventShell>
  if (!me) return <EventShell bare workspace="admin" title="Super Admin"><div className="event-panel event-skeleton" role="status" aria-label="Checking access"><span /><span /></div></EventShell>
  const can = permission => me.permissions.includes(permission)
  const permission = PERMISSION_FOR[section]
  if (!permission) return <Navigate to="/super-admin" replace />
  const nav = <ConsoleNav section={section} permissions={me.permissions} me={me} />
  return <EventShell bare workspace="admin" className="super-admin" title="Super Admin" sidebar={<nav className="studio-nav surface" aria-label="Admin navigation">{nav}</nav>} drawerNav={nav}>
    {!can(permission) ? <div className="event-panel empty-state sa-empty"><Icon icon="lucide:lock" aria-hidden="true" /><p>Your admin role does not include this area.</p></div> : <>
      {section === 'overview' && <OverviewSection />}
      {section === 'users' && <UsersSection id={id} can={can} />}
      {section === 'events' && <EventsSection id={id} can={can} />}
      {section === 'vendors' && <VendorsSection id={id} can={can} />}
      {section === 'moderation' && <ModerationSection id={id} can={can} />}
      {section === 'payments' && <PaymentsSection id={id} can={can} />}
      {section === 'notifications' && <NotificationsSection can={can} />}
      {section === 'platform' && <PlatformSection can={can} />}
      {section === 'audit' && <AuditSection />}
    </>}
  </EventShell>
}
