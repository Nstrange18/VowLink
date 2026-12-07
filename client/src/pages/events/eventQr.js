import { useEffect, useState } from 'react'
import QRCode from 'qrcode'

export const entryUrl = token => `${window.location.origin}/event-check-in/${token}`
export function useQrImage(value) {
  const [image, setImage] = useState('')
  useEffect(() => {
    let active = true
    if (!value) { setImage(''); return undefined }
    QRCode.toDataURL(value, { width: 320, margin: 1, errorCorrectionLevel: 'M' }).then(url => { if (active) setImage(url) }).catch(() => { if (active) setImage('') })
    return () => { active = false }
  }, [value])
  return image
}
