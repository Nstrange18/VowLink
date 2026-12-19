import { useCallback, useLayoutEffect, useRef, useState } from 'react'

// Shrinks an invitation card so all of it shows on one screen without scrolling.
// It uses CSS zoom at the card's full-size width, so the card shrinks evenly (narrower and
// shorter together) and the page around it closes up.
// The card is never made bigger than its designed size. On very tall cards the shrink
// stops at `min`, because past that point the writing would be too small to read.
// `reserve` is the room (in pixels) kept for whatever sits above and below the card.
//
// Mobile address bars grow and shrink while the guest scrolls. A height change on its own
// that is smaller than ADDRESS_BAR is ignored, so the card does not jump while scrolling.
const ADDRESS_BAR = 140

const viewport = () => ({ width: window.innerWidth, height: window.visualViewport?.height ?? window.innerHeight })

export default function useFitToScreen({ enabled = true, reserve = 120, min = 0.6, phoneMin = 0.85 } = {}) {
  const [node, setNode] = useState(null)
  const [fit, setFit] = useState({ zoom: 1, width: 0, phone: false })
  const zoomRef = useRef(1)
  const widthRef = useRef(0)
  const screen = useRef(null)
  const wideRef = useRef({ on: false, width: 0 })
  const [wide, setWide] = useState(false)
  const ref = useCallback(element => setNode(element), [])

  useLayoutEffect(() => {
    if (!enabled || !node || typeof window === 'undefined') { zoomRef.current = 1; setFit({ zoom: 1, width: 0, phone: false }); return undefined }
    const measure = () => {
      const current = viewport()
      const last = screen.current
      // Same width and only a small height change: an address bar, not a real resize.
      const view = last && last.width === current.width && Math.abs(last.height - current.height) < ADDRESS_BAR ? last : current
      screen.current = view
      // The card keeps the width it has at full size (the parent's width), so it shrinks
      // evenly instead of reflowing wider. getBoundingClientRect reports the zoomed size;
      // dividing by the zoom gives the designed height at that width.
      const width = Math.round(node.parentElement?.getBoundingClientRect().width || 0)
      const natural = node.getBoundingClientRect().height / zoomRef.current
      if (!natural || !width) return
      // Phones keep the card full width and only shrink it a little (phoneMin), because a
      // narrow screen makes small writing hard to read. The guest scrolls for the rest.
      const phone = view.width < 640
      const needed = (view.height - reserve) / natural
      // A card still too tall at `min` on a wide, short screen (a laptop) switches to its
      // side-by-side layout (the `wide` flag) instead of shrinking further. The switch holds
      // until the screen width changes, so the card does not flip back and forth.
      if (wideRef.current.on && wideRef.current.width !== view.width) { wideRef.current = { on: false, width: 0 }; setWide(false) }
      if (!wideRef.current.on && !phone && view.width >= 960 && view.width / view.height >= 1.25 && needed < min) {
        wideRef.current = { on: true, width: view.width }; setWide(true); return
      }
      const next = Math.max(phone ? phoneMin : min, Math.min(1, needed))
      if (Math.abs(next - zoomRef.current) < 0.01 && width === widthRef.current) return
      zoomRef.current = next
      widthRef.current = width
      setFit({ zoom: next, width, phone })
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(node)
    if (node.parentElement) observer?.observe(node.parentElement)
    window.addEventListener('resize', measure)
    document.fonts?.ready?.then(measure).catch(() => {})
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure) }
  }, [enabled, node, reserve, min, phoneMin])

  // Explicit pixel widths are multiplied by zoom, so the card ends up `zoom` times narrower and centred.
  // On phones the width is left free, so the card stays as wide as the screen.
  const style = fit.zoom >= 1 ? undefined : fit.phone ? { zoom: fit.zoom } : { zoom: fit.zoom, width: fit.width, marginInline: 'auto' }
  return { ref, style, zoom: fit.zoom, wide }
}
