import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import EventInvitationCard from './EventInvitationCard'
import InvitationScene from './InvitationScene'
import { templateOf } from './invitationTemplates'

// Draws the invitation as a picture. It renders the same card guests see, without
// anything personal: no guest name, note, link, reply or contact details.
export const IMAGE_SIZES = { card: { label: 'Card', note: 'Portrait, for sharing and print', width: 540, height: 756, scale: 3 }, story: { label: 'Story', note: 'Full phone screen, for Stories and Status', width: 360, height: 640, scale: 3 } }
const fail = message => Object.assign(new Error(message), { friendly: true })
const wait = ms => new Promise(resolve => { setTimeout(resolve, ms) })
const asDataUrl = async url => {
  // One dropped connection should not cost the organizer their image.
  const get = () => fetch(url, { referrerPolicy: 'no-referrer' })
  const response = await get().catch(async () => { await wait(800); return get() })
  if (!response.ok) throw new Error(`Could not load ${response.status}`)
  const blob = await response.blob()
  return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(blob) })
}

// Only the letters on the card need their fonts: find the faces in use and embed those,
// instead of every language of every font on the page.
const covers = (range, codes) => !range || range.split(',').some(part => {
  const [from, to] = part.trim().replace(/^U\+/i, '').split('-')
  const low = parseInt(from.replace(/\?/g, '0'), 16), high = parseInt(to || from.replace(/\?/g, 'F'), 16)
  return codes.some(code => code >= low && code <= high)
})
const familyOf = value => value.split(',')[0].trim().replace(/^["']|["']$/g, '').toLowerCase()
async function sheetRules(sheet) {
  try { return [...sheet.cssRules].map(rule => ({ rule, base: sheet.href || document.baseURI })) } catch { /* another site's stylesheet: read it as text */ }
  if (!/fonts\.googleapis\.com/.test(sheet.href || '')) return []
  const copy = new CSSStyleSheet()
  // Only a fallback: invitations use lettering served by VowLink.
  try { copy.replaceSync(await (await fetch(sheet.href)).text()) } catch { return [] }
  return [...copy.cssRules].map(rule => ({ rule, base: sheet.href }))
}
async function embedFonts(node) {
  const used = new Map()
  for (const element of node.querySelectorAll('*')) {
    const text = [...element.childNodes].filter(child => child.nodeType === 3).map(child => child.textContent).join('')
    if (!text.trim()) continue
    const style = getComputedStyle(element), key = `${familyOf(style.fontFamily)}|${style.fontStyle === 'normal' ? 'normal' : 'italic'}`
    const entry = used.get(key) || { weights: new Set(), text: '' }
    entry.weights.add(Number(style.fontWeight)); entry.text += text + text.toUpperCase(); used.set(key, entry)
  }
  const faces = (await Promise.all([...document.styleSheets].map(sheetRules))).flat().filter(({ rule }) => rule instanceof CSSFontFaceRule)
  const css = []
  for (const [key, { weights, text }] of used) {
    const [family, style] = key.split('|'), codes = [...new Set(text)].map(letter => letter.codePointAt(0))
    const named = faces.filter(({ rule }) => familyOf(rule.style.getPropertyValue('font-family')) === family)
    const own = named.filter(({ base }) => new URL(base).origin === location.origin)
    const same = own.length ? own : named
    const wanted = same.filter(({ rule }) => (rule.style.getPropertyValue('font-style') || 'normal') === style)
    for (const { rule, base } of (wanted.length ? wanted : same).filter(({ rule }) => covers(rule.style.getPropertyValue('unicode-range'), codes))) {
      const [low, high = low] = (rule.style.getPropertyValue('font-weight') || '400').split(' ').map(value => Number(value) || 400)
      const closest = [...weights].some(weight => (weight >= low && weight <= high) || Math.abs(weight - low) <= 100 || same.length < 8)
      const url = rule.style.getPropertyValue('src').match(/url\(["']?([^"')]+)["']?\)/)?.[1]
      if (!closest || !url) continue
      const data = url.startsWith('data:') ? url : await asDataUrl(new URL(url, base).href)
      css.push(`@font-face{font-family:"${rule.style.getPropertyValue('font-family').replace(/["']/g, '')}";font-style:${rule.style.getPropertyValue('font-style') || 'normal'};font-weight:${rule.style.getPropertyValue('font-weight') || 400};${rule.style.getPropertyValue('unicode-range') ? `unicode-range:${rule.style.getPropertyValue('unicode-range')};` : ''}src:url(${data})}`)
    }
  }
  return css.join('\n')
}
async function embedPictures(node) {
  for (const image of node.querySelectorAll('img')) { image.loading = 'eager'; image.src = await asDataUrl(image.currentSrc || image.src); await image.decode() }
  for (const element of node.querySelectorAll('.motif-painted span')) element.style.backgroundImage = `url("${await asDataUrl(element.style.backgroundImage.match(/url\(["']?([^"')]+)/)[1])}")`
}

// Artwork can hold hundreds of shapes. Each drawing becomes one picture first, with its
// colours resolved, so making the image takes a moment instead of a minute.
const PAINT = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'opacity', 'filter']
const PLACE = ['position', 'left', 'right', 'top', 'bottom', 'width', 'height', 'margin', 'transform', 'transform-origin', 'z-index', 'opacity', 'filter', 'display', 'justify-self', 'align-self']
async function flattenArt(node) {
  for (const svg of node.querySelectorAll('svg')) {
    const copy = svg.cloneNode(true), from = [...svg.querySelectorAll('*')], to = [...copy.querySelectorAll('*')], box = getComputedStyle(svg)
    from.forEach((shape, i) => { const style = getComputedStyle(shape); to[i].removeAttribute('class'); to[i].setAttribute('style', PAINT.map(name => `${name}:${style.getPropertyValue(name)}`).join(';')) })
    copy.removeAttribute('class'); copy.removeAttribute('style'); copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
    copy.setAttribute('width', parseFloat(box.width) * 3); copy.setAttribute('height', parseFloat(box.height) * 3)
    copy.setAttribute('fill', box.fill); copy.setAttribute('stroke', box.stroke)
    const picture = new Image()
    picture.alt = ''; picture.style.cssText = PLACE.map(name => `${name}:${box.getPropertyValue(name)}`).join(';') + ';max-width:none'
    picture.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`
    await picture.decode()
    svg.replaceWith(picture)
  }
}

export async function invitationImage({ event, settings, lifecycle, size = 'card', type = 'png' }) {
  const { width, height, scale } = IMAGE_SIZES[size]
  const story = size === 'story'
  // Designs shaped like an object (an arch, a bordered card) sit on their own backdrop.
  const framed = story || ['sanctuary', 'confetti', 'summit'].includes(settings.template)
  const holder = document.createElement('div')
  holder.className = 'event-onboarding invite-export-holder'
  holder.setAttribute('aria-hidden', 'true')
  document.body.append(holder)
  const root = createRoot(holder)
  try {
    flushSync(() => root.render(<div className={`invite-export is-${size}${framed ? ' is-framed' : ''}`} style={{ width, minHeight: height, '--invitation-accent': settings.accent }}>
      {framed && <InvitationScene event={event} template={settings.template} photo={settings.photoPlacement === 'backdrop' ? settings.photo?.url : ''} />}
      <div className="invite-export-card"><EventInvitationCard poster event={event} settings={settings} lifecycle={lifecycle} /></div>
    </div>))
    const node = holder.firstChild
    let fontEmbedCSS
    // A design falls back to its own artwork when a picture is gone, but a download must say so.
    try { await embedPictures(node) } catch { throw fail(settings.photo?.url ? 'Your photo could not be loaded, so the image was not made. Check your connection, or replace the photo, then try again.' : 'Part of the artwork could not be loaded. Check your connection and try again.') }
    await flattenArt(node)
    try { await document.fonts.ready; await wait(60); await document.fonts.ready; fontEmbedCSS = await embedFonts(node) } catch { throw fail('The lettering could not be loaded, so the image was not made. Check your connection and try again.') }
    const card = node.querySelector('.invite-export-card')
    // A story has a fixed height, so the whole card is scaled to sit inside it.
    if (story) card.style.transform = `translate(-50%, -50%) scale(${Math.min((width * 0.88) / card.offsetWidth, (height - 56) / card.offsetHeight)})`
    const { toCanvas } = await import('html-to-image')
    const tall = story ? height : Math.max(height, Math.ceil(node.scrollHeight))
    const canvas = await toCanvas(node, { width, height: tall, pixelRatio: scale, skipAutoScale: true, fontEmbedCSS, backgroundColor: '#ffffff' })
    const blob = await new Promise(resolve => { canvas.toBlob(resolve, type === 'jpeg' ? 'image/jpeg' : 'image/png', 0.92) })
    if (!blob || blob.size < 2000) throw new Error('Empty image')
    return { blob, width: width * scale, height: tall * scale }
  } finally { root.unmount(); holder.remove() }
}

const fileName = (event, size, type) => `${String(event.shared?.title || 'invitation').normalize('NFKD').replace(/[^\w\s-]/g, '').trim().toLowerCase().replace(/[\s_]+/g, '-').slice(0, 60) || 'invitation'}-${size === 'story' ? 'story' : 'invitation'}.${type === 'jpeg' ? 'jpg' : 'png'}`
export async function downloadInvitation(options) {
  const { size = 'card', type = 'png', event } = options
  const image = await invitationImage(options)
  const url = URL.createObjectURL(image.blob), link = document.createElement('a')
  link.href = url; link.download = fileName(event, size, type)
  document.body.append(link); link.click(); link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
  return image
}
export const imageError = (error, settings) => (error?.friendly ? error.message : `The ${templateOf(settings.template).name} design could not be turned into an image on this device. Try again, or use a recent version of Chrome, Edge or Safari.`)
