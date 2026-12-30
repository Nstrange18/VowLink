import { useState } from 'react'
import { Icon } from '@iconify/react'
import { toast } from '../../utils/toast'

// Saves the invitation as a picture. The drawing code loads only when it is used.
async function saveImage(options) {
  let tools
  try { tools = await import('./invitationImage') } catch { toast.error('Image not saved', { description: 'The image tools could not be loaded. Check your connection and try again.' }); return }
  try {
    const image = await tools.downloadInvitation(options)
    toast.success('Invitation image saved', { description: `${image.width} × ${image.height} pixels. Look in your downloads.` })
  } catch (error) { console.error('Invitation image failed', error); toast.error('Image not saved', { description: tools.imageError(error, options.settings) }) }
}

export default function DownloadInvitation({ event, settings }) {
  const [size, setSize] = useState('card')
  const [type, setType] = useState('png')
  const [busy, setBusy] = useState(false)
  const save = async () => { setBusy(true); await saveImage({ event, settings, size, type }); setBusy(false) }
  return <div className="stage-download surface">
    <div><strong>Invitation image</strong><small>The design above with your event details, ready to share. It never includes a guest’s name or private link.</small></div>
    <div className="segmented" role="group" aria-label="Image shape">{[['card', 'Card'], ['story', 'Story']].map(([key, label]) => <button key={key} type="button" aria-pressed={size === key} onClick={() => setSize(key)}>{label}</button>)}</div>
    <div className="segmented" role="group" aria-label="Image type">{[['png', 'PNG'], ['jpeg', 'JPEG']].map(([key, label]) => <button key={key} type="button" aria-pressed={type === key} onClick={() => setType(key)}>{label}</button>)}</div>
    <button type="button" className="btn" disabled={busy} aria-busy={busy} onClick={save}><Icon icon="lucide:download" aria-hidden="true" />{busy ? 'Drawing image…' : 'Download invitation'}</button>
  </div>
}

// The guest page's quiet version: one button, the card as a PNG.
export function SaveInvitation({ event, settings, lifecycle }) {
  const [busy, setBusy] = useState(false)
  return <button type="button" className="invite-save-image" disabled={busy} aria-busy={busy} onClick={async () => { setBusy(true); await saveImage({ event, settings, lifecycle }); setBusy(false) }}><Icon icon="lucide:download" aria-hidden="true" />{busy ? 'Drawing image…' : 'Save invitation as image'}</button>
}
