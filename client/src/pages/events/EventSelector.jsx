import { useEffect, useId, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '@iconify/react'
import api from '../../utils/api'
import { useEventScope } from './eventScope'
import { typeLabel } from './eventCatalog'

export default function EventSelector({ currentId = '' }) {
  const isCurrent = useEventScope()
  const navigate = useNavigate()
  const inputId = useId()
  const disclosure = useRef(null)
  const [open, setOpen] = useState(false)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (!open) return
    let active = true
    setData(null); setError('')
    async function load() {
      try {
        const response = await api.get('/events')
        if (active && isCurrent()) setData(response.data)
      } catch {
        if (active && isCurrent()) setError('Could not load your events.')
      }
    }
    load()
    return () => { active = false }
  }, [open, retry, isCurrent])
  function choose(change) {
    const value = change.target.value
    const event = data.events.find(item => item.id === value)
    const destination = value === 'legacy' && data.legacyWedding ? '/admin/dashboard'
      : event ? `/events/${event.id}${event.setupState === 'ready' ? '' : '/setup'}` : '/events'
    disclosure.current.open = false
    disclosure.current.querySelector('summary').focus()
    navigate(destination)
  }
  return <details className="event-selector" ref={disclosure} onToggle={change => setOpen(change.currentTarget.open)} onKeyDown={key => {
    if (key.key === 'Escape') { disclosure.current.open = false; disclosure.current.querySelector('summary').focus() }
  }}>
    <summary tabIndex={0}><Icon icon="lucide:arrow-left-right" aria-hidden="true" />Switch event</summary>
    <div className="event-selector-panel">
      {error ? <><p role="status">{error}</p><button type="button" onClick={() => setRetry(value => value + 1)}>Retry</button></>
        : !data ? <p role="status">Loading your events…</p>
          : <><label htmlFor={inputId}>Choose an event</label><select id={inputId} value={currentId} onChange={choose}>
            <option value="">Your events</option>
            {data.events.map(item => <option key={item.id} value={item.id}>{typeLabel(item)} · {item.shared.title}{item.setupState === 'draft' ? ' (Draft)' : ''}</option>)}
            {data.legacyWedding && <option value="legacy">Existing wedding dashboard</option>}
          </select><p>Each event has its own saved details.</p></>}
    </div>
  </details>
}
