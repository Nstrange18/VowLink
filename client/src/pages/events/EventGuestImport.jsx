import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import { toast } from '../../utils/toast'
import { DialogAlert, Sheet } from './EventUi'

const MAX_BYTES = 512 * 1024
const ORDER = ['choose', 'preview', 'done']
const STATUS = { ready: ['Ready', 'is-success', 'lucide:circle-check'], duplicate: ['Duplicate', 'is-quiet', 'lucide:copy'], invalid: ['Needs fixing', 'is-danger', 'lucide:circle-alert'] }

// Downloads an owner-only CSV through the authenticated API client.
export async function downloadFile(path, filename) {
  const response = await api.get(path, { responseType: 'blob' })
  const url = URL.createObjectURL(response.data instanceof Blob ? response.data : new Blob([response.data], { type: 'text/csv' }))
  const link = document.createElement('a')
  link.href = url; link.download = filename; document.body.appendChild(link); link.click(); link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// Upload → server-validated preview → confirm → report. Nothing is saved until
// the organizer confirms, and the server re-checks everything on import.
export default function EventGuestImport({ id, event, onClose, onImported }) {
  const [step, setStep] = useState('choose')
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState(null)
  const [result, setResult] = useState(null)
  const [show, setShow] = useState('all')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const input = useRef(null)
  const importKey = useRef(null)

  async function choose(selected) {
    setError('')
    if (!selected) return
    if (!/\.(csv|txt)$/i.test(selected.name)) { setError('Choose a .csv file. In Excel or Google Sheets, use File > Download > CSV.'); return }
    if (selected.size > MAX_BYTES) { setError('This file is larger than 512 KB. Import up to 500 guests at a time.'); return }
    setBusy(true)
    try {
      const csv = await selected.text()
      const response = await api.post(`/events/${id}/guests/import`, { csv, dryRun: true })
      importKey.current = crypto.randomUUID()
      setFile({ name: selected.name, csv }); setPreview(response.data); setShow(response.data.summary.invalid || response.data.summary.duplicate ? 'problems' : 'all'); setStep('preview')
    } catch (err) { setError(err.response?.data?.message || 'Could not read this file. Check it is a CSV and try again.') }
    finally { setBusy(false); if (input.current) input.current.value = '' }
  }
  async function confirmImport() {
    if (busy) return
    setBusy(true); setError('')
    try {
      const response = await api.post(`/events/${id}/guests/import`, { csv: file.csv, dryRun: false, importKey: importKey.current })
      setResult(response.data); setStep('done'); onImported?.()
      toast.success(`${response.data.imported} ${response.data.imported === 1 ? 'guest' : 'guests'} imported`, { description: response.data.rejected?.length ? `${response.data.rejected.length} rows were skipped. See the report.` : 'Every ready row was added.' })
    } catch (err) {
      const message = err.response?.data?.message || 'The import was interrupted. Nothing was added. Please try again.'
      setError(message); toast.error('Import not completed', { description: message })
    } finally { setBusy(false) }
  }
  async function template() {
    try { await downloadFile(`/events/${id}/guests/template`, 'vowlink-guest-template.csv') } catch { toast.error('Could not download the template') }
  }
  const summary = preview?.summary
  const rows = preview?.rows.filter(row => show === 'all' || (show === 'ready' ? row.status === 'ready' : row.status !== 'ready')) || []
  const title = step === 'done' ? 'Import complete' : step === 'preview' ? 'Check your guests' : 'Import guests from a spreadsheet'
  return <Sheet title={title} className="sheet-wide" onClose={() => { if (!busy) onClose() }}>
    <div className="import-flow">
      <ol className="import-steps" aria-label="Import steps">{[['choose', 'Upload'], ['preview', 'Review'], ['done', 'Report']].map(([key, label], index) =>
        <li key={key} className={index === ORDER.indexOf(step) ? 'is-current' : index < ORDER.indexOf(step) ? 'is-done' : ''} aria-current={step === key ? 'step' : undefined}><span>{index + 1}</span>{label}</li>)}</ol>
      <DialogAlert title="Import problem">{error}</DialogAlert>

      {step === 'choose' && <>
        <div className="import-help">
          <p>Use our template, or any CSV with a <strong>Name</strong> column. VowLink also reads optional Phone, Email, Category, Group, Party size, Greeting and Message columns.</p>
          {event.type === 'wedding' && <p className="event-muted">Spreadsheets from the original VowLink wedding importer work as they are, including Sender Group.</p>}
          <button type="button" className="btn" onClick={template}><Icon icon="lucide:download" aria-hidden="true" />Download template</button>
        </div>
        <label className={`drop-zone${busy ? ' is-busy' : ''}`} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); choose(e.dataTransfer.files?.[0]) }}>
          <input ref={input} type="file" accept=".csv,.txt,text/csv" onChange={e => choose(e.target.files?.[0])} disabled={busy} />
          <Icon icon={busy ? 'lucide:loader-circle' : 'lucide:file-spreadsheet'} className={busy ? 'vl-toast-spin' : ''} aria-hidden="true" />
          <strong>{busy ? 'Checking your file…' : 'Choose a CSV file'}</strong>
          <span>or drop it here · up to 500 guests</span>
        </label>
      </>}

      {step === 'preview' && preview && <>
        <p className="import-file"><Icon icon="lucide:file-check-2" aria-hidden="true" />{file.name}{preview.format === 'wedding' && <span className="chip is-quiet">Wedding importer format</span>}</p>
        <div className="import-summary">
          <div><strong>{summary.existingPeople}</strong><span>guests now</span></div>
          <div><strong>{summary.people}</strong><span>new guests ({summary.ready} {summary.ready === 1 ? 'row' : 'rows'})</span></div>
          <div className={summary.invalid ? 'is-danger' : ''}><strong>{summary.invalid + summary.duplicate}</strong><span>{summary.duplicate} duplicate · {summary.invalid} invalid</span></div>
          <div className={summary.fits ? '' : 'is-danger'}><strong>{summary.totalPeople ?? summary.existingPeople + summary.people}</strong><span>total of {summary.limit} people</span></div>
        </div>
        <p className={`import-capacity${summary.fits ? '' : ' is-danger'}`} role={summary.fits ? 'status' : 'alert'}>{summary.fits
          ? `After this import: ${summary.existingPeople + summary.people} of ${summary.limit} people${summary.plan ? ` on your ${summary.plan} plan` : ' (free preparation)'}. ${summary.remaining - summary.people} ${summary.remaining - summary.people === 1 ? 'place' : 'places'} will be left.`
          : `This import adds ${summary.people} people, but only ${summary.remaining} ${summary.remaining === 1 ? 'place is' : 'places are'} left${summary.plan ? ` on your ${summary.plan} plan` : ''}: ${summary.over ?? summary.existingPeople + summary.people - summary.limit} over the allowance. Nothing has been imported. Remove rows or reduce party sizes${summary.plan && summary.plan !== 'Pro' ? ', or upgrade the plan' : ''}.`}
          {!summary.fits && summary.plan && summary.plan !== 'Pro' && <> <Link to={`/events/${id}/plan`} onClick={onClose}>Compare plans</Link></>}</p>
        {preview.columns.ignored.length > 0 && <p className="event-muted">Not imported: {preview.columns.ignored.join(', ')} column{preview.columns.ignored.length === 1 ? '' : 's'}.</p>}
        <div className="segmented" role="group" aria-label="Show rows">{[['all', 'All rows', summary.rows], ['ready', 'Ready', summary.ready], ['problems', 'Problems', summary.invalid + summary.duplicate]].map(([key, label, count]) =>
          <button key={key} type="button" aria-pressed={show === key} onClick={() => setShow(key)}>{label}<small>{count}</small></button>)}</div>
        <div className="import-table" role="region" aria-label="Rows in this file" tabIndex={0}>
          <table><thead><tr><th scope="col">Row</th><th scope="col">Guest</th><th scope="col">Party</th><th scope="col">Details</th><th scope="col">Status</th></tr></thead>
            <tbody>{rows.map(row => <tr key={row.row} className={`is-${row.status}`}>
              <td>{row.row}</td>
              <td><strong>{row.guestName || <em>No name</em>}</strong>{row.greeting && <small>{row.greeting}</small>}</td>
              <td>{row.allowedGuests || '–'}</td>
              <td><small>{[row.category, row.group, row.email, row.phoneNumber && `+${row.phoneNumber}`].filter(Boolean).join(' · ')}</small></td>
              <td><span className={`chip ${STATUS[row.status][1]}`}><Icon icon={STATUS[row.status][2]} aria-hidden="true" />{STATUS[row.status][0]}</span>
                {[...row.issues, ...row.warnings].map(note => <small key={note} className={row.issues.includes(note) ? 'row-issue' : 'row-warning'}>{note}</small>)}</td>
            </tr>)}</tbody></table>
          {!rows.length && <p className="event-muted import-empty">No rows in this view.</p>}
        </div>
        <div className="sheet-actions">
          <button type="button" className="event-primary" disabled={busy || !summary.ready || !summary.fits} onClick={confirmImport}>{busy ? 'Importing…' : `Import ${summary.ready} ${summary.ready === 1 ? 'guest' : 'guests'}`}</button>
          <button type="button" disabled={busy} onClick={() => { setStep('choose'); setPreview(null); setError('') }}>Choose another file</button>
          <button type="button" className="text-button" disabled={busy} onClick={onClose}>Cancel</button>
        </div>
      </>}

      {step === 'done' && result && <>
        <div className="import-result"><Icon icon="lucide:circle-check" aria-hidden="true" /><div><strong>{result.replayed ? `This import was already completed: ${result.imported} guests were added.` : `${result.imported} ${result.imported === 1 ? 'guest' : 'guests'} added to your list.`}</strong>
          <span>{result.rejected?.length ? `${result.rejected.length} ${result.rejected.length === 1 ? 'row was' : 'rows were'} skipped.` : 'No rows were skipped.'}</span></div></div>
        {result.rejected?.length > 0 && <ul className="import-rejected">{result.rejected.map(row => <li key={row.row}><strong>Row {row.row}{row.guestName ? ` · ${row.guestName}` : ''}</strong><span>{row.issues.join(' ')}</span></li>)}</ul>}
        <div className="sheet-actions"><button type="button" className="event-primary" onClick={onClose}>Done</button></div>
      </>}
    </div>
  </Sheet>
}
