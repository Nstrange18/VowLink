import { expect } from 'vitest'
import { waitFor as rtlWaitFor } from '@testing-library/react'
import { toast } from '../utils/toast'

// Errors now appear as popups (toast.error) instead of inline alert boxes.
// Test files that use these helpers mock '../utils/toast' with vi.fn()s.
export const errorToastText = () => toast.error.mock.calls
  .map(([title, options]) => [title, options?.description].filter(Boolean).join(' '))
  .join('\n')

export const findErrorToast = text => rtlWaitFor(() => expect(errorToastText()).toContain(text))

// Presses the action button (for example "Retry") on the latest error popup.
export const pressErrorToastAction = () => {
  const call = [...toast.error.mock.calls].reverse().find(([, options]) => options?.action)
  if (!call) throw new Error('No error popup with an action was shown')
  call[1].action.onClick()
}
