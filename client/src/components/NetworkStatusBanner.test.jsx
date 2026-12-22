import { act, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import NetworkStatusBanner from './NetworkStatusBanner'
import ThemeToggle from './ThemeToggle'

afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = '' })

test('the connection banner sits at the top, away from save bars and toasts, and advisories fade on their own', async () => {
  vi.useFakeTimers()
  render(<NetworkStatusBanner />)
  await act(async () => { window.dispatchEvent(new CustomEvent('vowlink:api-network-issue', { detail: { type: 'network-failure' } })) })
  expect(screen.getByText('Connection issue')).toBeTruthy()
  expect(document.querySelector('.network-status-layer').className).toContain('top-3')
  expect(document.querySelector('.network-status-layer').className).not.toContain('bottom-')
  expect(screen.getByRole('button', { name: 'Dismiss network status' }).className).toContain('h-11')
  await act(async () => { vi.advanceTimersByTime(10001) })
  expect(screen.queryByText('Connection issue')).toBeNull()
  vi.useRealTimers()
})

test('a coarse round-trip estimate alone no longer shows a weak-connection banner', () => {
  Object.defineProperty(navigator, 'connection', { configurable: true, value: { effectiveType: '4g', downlink: 0.4, rtt: 1500, addEventListener() {}, removeEventListener() {} } })
  render(<NetworkStatusBanner />)
  expect(screen.queryByText('Weak connection')).toBeNull()
  delete navigator.connection
})

test('the theme switch shows an icon, not a letter', () => {
  render(<ThemeToggle theme="dark" onToggle={() => {}} />)
  const button = screen.getByRole('button', { name: 'Switch to light theme' })
  expect(button.querySelector('svg')).toBeTruthy()
  expect(button.textContent).toBe('Light')
})
