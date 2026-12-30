import { useEffect, useState } from 'react'
import { Icon } from '@iconify/react'
import GuidedTour from './GuidedTour'
import { automaticToursQuiet } from './welcome/welcomeStore'

const PageMiniTour = ({ title = 'Quick tour', storageKey, steps = [], className = '' }) => {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!storageKey || steps.length === 0) return
    if (localStorage.getItem(storageKey)) return
    const timer = window.setTimeout(() => { if (!automaticToursQuiet()) setOpen(true) }, 450)
    return () => window.clearTimeout(timer)
  }, [storageKey, steps.length])

  if (steps.length === 0) return null

  return (
    <>
      <GuidedTour
        open={open}
        title={title}
        steps={steps}
        storageKey={storageKey}
        onClose={() => setOpen(false)}
      />
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex w-fit items-center justify-center gap-2 rounded-full border border-[#D8B76A]/25 bg-red-100 px-4 py-2 text-[10px] font-bold uppercase tracking-wider text-red-900 transition hover:bg-red-200 ${className}`}
      >
        <Icon icon="lucide:map" className="h-3.5 w-3.5" />
        Take Tour
      </button>
    </>
  )
}

export default PageMiniTour
