import { useCallback, useEffect, useRef, useState } from 'react'

// Camera QR scanning shared by every check-in screen (original weddings and events).
// Uses the browser's BarcodeDetector where it exists (Chrome, Android) and falls back to
// jsQR on a canvas (iPhone Safari and others), so scanning works on every phone camera.
// onCode(raw) receives each decoded value; the same value is ignored for `repeatMs`.
// The caller owns the <video> ref and passes it in.
export default function useQrScanner(onCode, { videoRef, repeatMs = 2500 }) {
  const stream = useRef(null)
  const frame = useRef(null)
  const active = useRef(false)
  const last = useRef({ value: '', at: 0 })
  const handler = useRef(onCode)
  const [state, setState] = useState('idle') // idle | starting | scanning | denied | unavailable | error
  const [message, setMessage] = useState('')
  useEffect(() => { handler.current = onCode }, [onCode])

  const stop = useCallback(() => {
    active.current = false
    if (frame.current) cancelAnimationFrame(frame.current)
    frame.current = null
    stream.current?.getTracks().forEach(track => track.stop())
    stream.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    setState('idle'); setMessage('')
  }, [videoRef])
  useEffect(() => stop, [stop])
  // Release the camera when the page is hidden (phone locked, app switched).
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden' && active.current) stop() }
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [stop])

  const start = useCallback(async () => {
    if (active.current) return
    if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) {
      setState('unavailable'); setMessage('This browser cannot open the camera here. Use the phone camera app to scan the pass, or search for the guest by name.')
      return
    }
    setState('starting'); setMessage('Starting the camera…')
    try {
      let detect
      if ('BarcodeDetector' in window && (await window.BarcodeDetector.getSupportedFormats?.() || ['qr_code']).includes('qr_code')) {
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] })
        detect = async video => (await detector.detect(video))?.[0]?.rawValue || ''
      } else {
        const { default: jsQR } = await import('jsqr')
        const canvas = document.createElement('canvas')
        const context = canvas.getContext('2d', { willReadFrequently: true })
        detect = async video => {
          const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight))
          canvas.width = Math.round(video.videoWidth * scale); canvas.height = Math.round(video.videoHeight * scale)
          context.drawImage(video, 0, 0, canvas.width, canvas.height)
          const image = context.getImageData(0, 0, canvas.width, canvas.height)
          return jsQR(image.data, image.width, image.height, { inversionAttempts: 'dontInvert' })?.data || ''
        }
      }
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      active.current = true
      const video = videoRef.current
      if (video) { video.srcObject = stream.current; video.setAttribute('playsinline', ''); video.muted = true; await video.play() }
      setState('scanning'); setMessage('Point the camera at the guest’s entry QR.')
      let busy = false
      const loop = async () => {
        if (!active.current) return
        const current = videoRef.current
        if (!busy && current?.readyState >= 2 && current.videoWidth) {
          busy = true
          try {
            const value = await detect(current)
            const now = Date.now()
            if (value && !(value === last.current.value && now - last.current.at < repeatMs)) {
              last.current = { value, at: now }
              await handler.current?.(value)
            }
          } catch { /* A frame that could not be read: keep scanning. */ }
          busy = false
        }
        frame.current = requestAnimationFrame(loop)
      }
      frame.current = requestAnimationFrame(loop)
    } catch (error) {
      stream.current?.getTracks().forEach(track => track.stop()); stream.current = null; active.current = false
      if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') { setState('denied'); setMessage('Camera access was blocked. Allow the camera for this site in your browser settings, then try again. You can still search for guests by name.') }
      else if (error?.name === 'NotFoundError' || error?.name === 'OverconstrainedError') { setState('unavailable'); setMessage('No camera was found on this device.') }
      else { setState('error'); setMessage('The camera could not start. Close other apps using it and try again.') }
    }
  }, [repeatMs, videoRef])

  return { state, message, start, stop, scanning: state === 'scanning' || state === 'starting' }
}

// Pulls a check-in token out of a scanned value: a full pass link or a bare token.
export function tokenFrom(value, path) {
  const text = String(value || '').trim()
  const match = text.match(new RegExp(`/${path}/([a-zA-Z0-9_-]+)`))
  if (match) return match[1]
  return /^[a-zA-Z0-9_-]{16,128}$/.test(text) ? text : ''
}
