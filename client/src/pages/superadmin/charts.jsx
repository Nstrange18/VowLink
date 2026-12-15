import { number } from './adminUi'

// Small, dependency-free SVG charts for the admin overview. Colours come from
// the theme variables, so both light and dark themes work. Each chart also has
// a text table for screen readers.
// "2026-12-15" -> "15 Dec", "2026-12" -> "Dec 2026". Labels sit outside the
// stretched SVG so the text keeps its proportions.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
function shortBucket(bucket) {
  const [y, m, d] = String(bucket).split('-')
  if (!m) return bucket
  return d ? `${Number(d)} ${MONTHS[Number(m) - 1]}` : `${MONTHS[Number(m) - 1]} ${y}`
}

export function ColumnChart({ title, series, valueKey = 'count', format = number, empty = 'No activity in this period.' }) {
  if (!series?.length) return <figure className="sa-chart"><figcaption>{title}</figcaption><p className="event-muted sa-chart-empty">{empty}</p></figure>
  const max = Math.max(1, ...series.map(item => item[valueKey] || 0))
  const width = 600, height = 160, gap = 4
  const bar = Math.max(2, (width - gap * (series.length - 1)) / series.length)
  return <figure className="sa-chart">
    <figcaption>{title}<span>{format(series.reduce((sum, item) => sum + (item[valueKey] || 0), 0))} total</span></figcaption>
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${title}: ${series.length} periods`} preserveAspectRatio="none">
      <line x1="0" x2={width} y1={height} y2={height} className="sa-chart-axis" />
      {series.map((item, index) => {
        const h = Math.max(item[valueKey] ? 3 : 0, ((item[valueKey] || 0) / max) * (height - 8))
        return <g key={item.bucket}><rect className="sa-chart-bar" x={index * (bar + gap)} y={height - h} width={bar} height={h} rx="2"><title>{`${item.bucket}: ${format(item[valueKey] || 0)}`}</title></rect></g>
      })}
    </svg>
    <div className="sa-chart-axis-labels" aria-hidden="true"><span>{shortBucket(series[0].bucket)}</span><span>{shortBucket(series[series.length - 1].bucket)}</span></div>
    <table className="sr-only"><caption>{title}</caption><tbody>{series.map(item => <tr key={item.bucket}><th scope="row">{item.bucket}</th><td>{format(item[valueKey] || 0)}</td></tr>)}</tbody></table>
  </figure>
}

// Horizontal bars for a breakdown (event types, plans, statuses).
export function BarList({ title, items, onPick }) {
  const max = Math.max(1, ...items.map(item => item.value))
  const total = items.reduce((sum, item) => sum + item.value, 0)
  return <figure className="sa-chart sa-barlist">
    <figcaption>{title}<span>{number(total)}</span></figcaption>
    {items.length === 0 || total === 0 ? <p className="event-muted sa-chart-empty">Nothing recorded yet.</p> : <ul>{items.map(item => {
      const content = <><span className="sa-bar-label">{item.label}</span><span className="sa-bar-track" aria-hidden="true"><span style={{ width: `${(item.value / max) * 100}%` }} /></span><span className="sa-bar-value">{number(item.value)}</span></>
      return <li key={item.key}>{onPick ? <button type="button" onClick={() => onPick(item.key)} aria-label={`${item.label}: ${item.value}. Show them`}>{content}</button> : <div>{content}</div>}</li>
    })}</ul>}
  </figure>
}
