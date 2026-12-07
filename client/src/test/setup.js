import { afterEach, beforeEach, vi } from 'vitest'
import { cleanup, configure } from '@testing-library/react'
import { Socket } from 'node:net'
import { env } from 'node:process'

// The default 1-second UI wait is too short on shared CI runners and on a busy
// development PC (failures showed the page still on its loading skeleton).
// Assertions are unchanged; a broken UI still fails after this bound.
configure({ asyncUtilTimeout: env.CI === 'true' ? 10000 : 5000 })

// JSDOM has no modal top layer. Model open/close for navigation assertions;
// native focus trapping and Escape are verified separately in the browser.
const dialogFocus = new WeakMap()
if (!HTMLDialogElement.prototype.showModal) HTMLDialogElement.prototype.showModal = function () {
  dialogFocus.set(this, document.activeElement)
  this.setAttribute('open', '')
}
if (!HTMLDialogElement.prototype.close) HTMLDialogElement.prototype.close = function () {
  this.removeAttribute('open')
  dialogFocus.get(this)?.focus()
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  // Freeze dates without replacing timers used by user-event and React.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2030-01-01T12:00:00Z'))
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})

  const blockNetwork = () => {
    throw new Error('Unexpected network request: mock the service in this test')
  }
  vi.stubGlobal('fetch', vi.fn(blockNetwork))
  vi.spyOn(XMLHttpRequest.prototype, 'open').mockImplementation(blockNetwork)
  vi.spyOn(Socket.prototype, 'connect').mockImplementation(blockNetwork)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  localStorage.clear()
  sessionStorage.clear()
})
