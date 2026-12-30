export const naira = amount => amount === null || amount === undefined || amount === '' ? '' : new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(amount)
export const shortDate = value => value ? new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''
export const apiError = (error, fallback) => error?.response?.data?.message || fallback

export const STATUS = {
  draft: { label: 'Draft', tone: 'is-quiet', icon: 'lucide:pencil' },
  pending_review: { label: 'In review', tone: 'is-accent', icon: 'lucide:hourglass' },
  changes_requested: { label: 'Changes requested', tone: 'is-warning', icon: 'lucide:message-square-warning' },
  approved: { label: 'Approved', tone: 'is-success', icon: 'lucide:badge-check' },
  rejected: { label: 'Declined', tone: 'is-danger', icon: 'lucide:circle-x' },
  suspended: { label: 'Suspended', tone: 'is-danger', icon: 'lucide:ban' },
}
export const LISTING = {
  not_approved: 'Not listed yet', on_hold: 'Hidden while VowLink reviews a report', paused: 'Hidden by you', trial: 'Listed · free trial', paid: 'Listed',
  trial_available: 'Approved · free listing ready to start', expired: 'Not listed',
}

// Reads an image file as a data URI after a size and type check.
export function readImage(file) {
  return new Promise((resolve, reject) => {
    if (!file) return reject(new Error('Choose an image.'))
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return reject(new Error('Use a JPEG, PNG or WebP image.'))
    if (file.size > 5 * 1024 * 1024) return reject(new Error('Images must be 5 MB or smaller.'))
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error('Could not read that image.'))
    reader.readAsDataURL(file)
  })
}
export const whatsappLink = number => number ? `https://wa.me/${number}` : ''
