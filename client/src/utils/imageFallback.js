// One placeholder for every image that fails to load (a deleted upload, a dead link, a
// file that is still processing), so no page ever shows the browser's broken-image icon.
// A single capturing listener covers every <img> on every page, including ones added later.
// Mark an image with data-no-fallback to opt out (for example when it hides itself on error).
// Drawn at a fixed small size; the CSS class shows it centred and only scales it down for
// small thumbnails, with a soft tint behind it that suits light and dark themes.
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="104" viewBox="0 0 160 104">
<g fill="none" stroke="rgb(128,128,128)" stroke-opacity="0.75" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
<rect x="58" y="14" width="44" height="34" rx="5"/><circle cx="70" cy="25" r="4"/><path d="M61 45l13-13 9 9 7-7 11 11"/>
</g>
<text x="80" y="76" text-anchor="middle" font-family="system-ui, sans-serif" font-size="12" fill="rgb(128,128,128)">Image unavailable</text>
</svg>`
export const IMAGE_PLACEHOLDER = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(SVG)}`

export function applyImageFallback(image) {
  if (!image || image.tagName !== 'IMG' || image.dataset.noFallback !== undefined || image.dataset.fallbackApplied) return false
  image.dataset.fallbackApplied = 'true'
  image.removeAttribute('srcset')
  image.src = IMAGE_PLACEHOLDER
  image.classList.add('image-fallback')
  if (!image.getAttribute('alt')) image.setAttribute('alt', 'Image unavailable')
  return true
}

export function installImageFallback(target = typeof window !== 'undefined' ? window : null) {
  if (!target || target.__vowlinkImageFallback) return
  target.__vowlinkImageFallback = true
  // Image errors do not bubble, so listen in the capture phase.
  target.addEventListener('error', (event) => applyImageFallback(event.target), true)
}
