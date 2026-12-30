import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Icon } from '@iconify/react'
import { useAdminData, Loading, Failed, SectionHead, Segmented, Chip, naira, number, dateTime, TYPE_LABEL } from './adminUi'
import { ColumnChart, BarList } from './charts'

const RANGES = [['7d', '7 days'], ['30d', '30 days'], ['90d', '90 days'], ['365d', '12 months'], ['all', 'All time']]

function Tile({ label, value, note, to, icon, tone }) {
  const body = <><span className={`sa-tile-icon${tone ? ` ${tone}` : ''}`} aria-hidden="true"><Icon icon={icon} /></span><span className="sa-tile-copy"><small>{label}</small><strong>{value}</strong>{note && <em>{note}</em>}</span></>
  return to ? <Link className="sa-tile surface" to={to}>{body}</Link> : <div className="sa-tile surface">{body}</div>
}

export default function OverviewSection() {
  const [range, setRange] = useState('30d')
  const navigate = useNavigate()
  const { data, error, loading, reload } = useAdminData('/admin/overview', { range }, { title: 'Could not load platform metrics' })
  const d = data
  return <>
    <SectionHead eyebrow="Super Admin" title="Platform overview" intro="Live counts from the connected database. Pick a period for growth, purchases and revenue.">
      <Segmented label="Period" value={range} onChange={setRange} options={RANGES} />
    </SectionHead>
    {!d && !error && <Loading rows={4} label="Loading metrics" />}
    {!d && error && <Failed retry={reload} />}
    {d && <div className={`sa-overview${loading ? ' is-refreshing' : ''}`} aria-busy={loading}>
      <p className="sa-source"><Icon icon="lucide:database" aria-hidden="true" />Data from <strong>{d.source.database}</strong> ({d.source.environment}) · updated {dateTime(d.source.generatedAt)}</p>

      <section className="sa-pending surface" aria-labelledby="sa-pending-title">
        <h2 id="sa-pending-title">Needs attention</h2>
        <ul>{d.pending.map(item => <li key={item.key} className={item.count ? 'has-items' : ''}>
          {item.link ? <Link to={item.link}><strong>{number(item.count)}</strong><span>{item.label}</span><Icon icon="lucide:chevron-right" aria-hidden="true" /></Link>
            : <div><strong>{number(item.count)}</strong><span>{item.label}</span></div>}
        </li>)}</ul>
      </section>

      <h2 className="sa-group-title">Accounts</h2>
      <div className="sa-tiles">
        <Tile icon="lucide:users" label="Total accounts" value={number(d.users.total)} note={`${number(d.users.newInRange)} new in period`} to="/super-admin/users" />
        <Tile icon="lucide:calendar-heart" label="Organizers" value={number(d.users.organizers)} note="Own at least one event" to="/super-admin/users?kind=organizers" />
        <Tile icon="lucide:store" label="Vendor profiles" value={number(d.users.vendors)} to="/super-admin/users?kind=vendors" />
        <Tile icon="lucide:heart" label="Original wedding accounts" value={number(d.users.legacyWeddings)} to="/super-admin/users?kind=legacy" />
        <Tile icon="lucide:user-x" label="Suspended" value={number(d.users.suspended)} tone={d.users.suspended ? 'is-danger' : ''} to="/super-admin/users?kind=suspended" />
      </div>
      <div className="sa-chart-grid">
        <ColumnChart title="New accounts" series={d.users.series} />
        <ColumnChart title="Events created" series={d.events.series} />
      </div>

      <h2 className="sa-group-title">Events</h2>
      <div className="sa-tiles">
        <Tile icon="lucide:calendar" label="Events" value={number(d.events.total)} note={`${number(d.events.legacyWeddingDashboards)} original wedding dashboards`} to="/super-admin/events" />
        <Tile icon="lucide:globe" label="Published" value={number(d.events.lifecycle.published)} note={`${number(d.events.upcomingPublished)} upcoming`} to="/super-admin/events?lifecycle=published" />
        <Tile icon="lucide:pencil-ruler" label="Drafts" value={number(d.events.lifecycle.draft)} to="/super-admin/events?lifecycle=draft" />
        <Tile icon="lucide:flag" label="Completed" value={number(d.events.lifecycle.completed)} to="/super-admin/events?lifecycle=completed" />
        <Tile icon="lucide:shield-ban" label="Restricted" value={number(d.events.restricted)} tone={d.events.restricted ? 'is-warning' : ''} to="/super-admin/events?restricted=true" />
      </div>
      <div className="sa-chart-grid">
        <BarList title="Events by type" items={d.events.byType.map(t => ({ key: t.type, label: TYPE_LABEL[t.type] || t.type, value: t.count }))} onPick={type => navigate(`/super-admin/events?type=${type}`)} />
        <BarList title="Events by plan" items={[['free', 'Classic', d.events.byPlan.classic], ['plus', 'Plus', d.events.byPlan.plus], ['pro', 'Pro', d.events.byPlan.pro], ['none', 'No plan yet', d.events.byPlan.none]].map(([key, name, value]) => ({ key, label: name, value }))}
          onPick={plan => navigate(`/super-admin/events?plan=${plan}`)} />
      </div>

      <h2 className="sa-group-title">Revenue in period</h2>
      <div className="sa-tiles">
        <Tile icon="lucide:receipt" label="Event plans and upgrades" value={naira(d.purchases.revenueNgn)} note={`Classic ${d.purchases.classic} · Plus ${d.purchases.plus} · Pro ${d.purchases.pro} · ${d.purchases.upgrades} upgrades`} to="/super-admin/payments?kind=event_plan" />
        <Tile icon="lucide:message-circle" label="WhatsApp credits" value={naira(d.whatsapp.revenueNgn)} note={`${number(d.whatsapp.packsSold)} packs · ${number(d.whatsapp.creditsSold)} credits`} to="/super-admin/payments?kind=whatsapp_credits" />
        <Tile icon="lucide:store" label="Vendor listings" value={naira(d.vendors.revenueNgn)} note={`${number(d.vendors.paymentsInRange)} manual 30-day payments`} to="/super-admin/payments?kind=vendor_listing" />
      </div>
      <div className="sa-chart-grid is-single"><ColumnChart title="Event plan revenue" series={d.purchases.series} valueKey="amountNgn" format={naira} /></div>

      <h2 className="sa-group-title">WhatsApp</h2>
      <div className="sa-tiles">
        <Tile icon="lucide:send" label="Event sends in period" value={number(d.whatsapp.eventSends)} note={Object.entries(d.whatsapp.sendsByStatus).map(([k, v]) => `${k} ${v}`).join(' · ') || 'None'} />
        <Tile icon="lucide:wallet" label="Unused credits held" value={number(d.whatsapp.outstandingCredits)} note={`${number(d.whatsapp.accountsWithCredits)} accounts`} />
        <Tile icon="lucide:history" label="Original dashboard sends" value={number(d.whatsapp.originalDashboardSends)} note="In period" />
      </div>

      <h2 className="sa-group-title">Vendors</h2>
      <div className="sa-tiles">
        <Tile icon="lucide:badge-check" label="Approved" value={number(d.vendors.approved)} to="/super-admin/vendors?status=approved" />
        <Tile icon="lucide:hourglass" label="Waiting for review" value={number(d.vendors.pending)} tone={d.vendors.pending ? 'is-warning' : ''} to="/super-admin/vendors?status=pending_review" />
        <Tile icon="lucide:ban" label="Suspended" value={number(d.vendors.suspended)} to="/super-admin/vendors?status=suspended" />
        <Tile icon="lucide:gift" label="Active free trials" value={number(d.vendors.listing.trials)} to="/super-admin/payments?view=attention" />
        <Tile icon="lucide:calendar-check" label="Paid listing periods" value={number(d.vendors.listing.paid)} note={`${number(d.vendors.listing.expired)} expired · ${number(d.vendors.listing.live)} live now`} to="/super-admin/payments?view=attention" />
        <Tile icon="lucide:mail" label="New inquiries" value={number(d.vendors.inquiriesInRange)} note="Sent to vendors in period" />
      </div>
      <p className="sa-footnote"><Icon icon="lucide:info" aria-hidden="true" />{d.vendors.billingNote}</p>

      <h2 className="sa-group-title">Moderation</h2>
      <div className="sa-tiles">
        <Tile icon="lucide:flag" label="Open cases" value={number(d.moderation.open)} to="/super-admin/moderation" tone={d.moderation.open ? 'is-warning' : ''} />
        <Tile icon="lucide:siren" label="High severity" value={number(d.moderation.high)} to="/super-admin/moderation?severity=high" tone={d.moderation.high ? 'is-danger' : ''} />
        <Tile icon="lucide:check-check" label="Resolved" value={number(d.moderation.byStatus.resolved || 0)} note={`${number(d.moderation.byStatus.dismissed || 0)} dismissed`} to="/super-admin/moderation?status=all" />
      </div>
      <p className="sa-footnote"><Chip tone="is-quiet" icon="lucide:lock">Counts only</Chip> Guest names and contact details are never shown in the admin console.</p>
    </div>}
  </>
}
