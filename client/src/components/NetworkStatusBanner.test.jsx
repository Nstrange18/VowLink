import { act, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import NetworkStatusBanner from './NetworkStatusBanner'
import ThemeToggle from './ThemeToggle'

afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = '' })

test('the connection banner sits above a sticky save bar instead of covering it', async () => {
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => { callback(0); return 1 })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
  const bar = document.createElement('div')
  bar.className = 'save-bar'
  bar.getBoundingClientRect = () => ({ top: 720, bottom: 790, height: 70, left: 0, right: 375, width: 375 })
  document.body.appendChild(bar)

  render(<NetworkStatusBanner />)
  await act(async () => { window.dispatchEvent(new CustomEvent('vowlink:api-network-issue', { detail: { type: 'network-failure' } })) })

  expect(screen.getByText('Connection issue')).toBeTruthy()
  // 800 - 720 + 12px gap
  expect(document.querySelector('.network-status-layer').style.bottom).toBe('92px')
  expect(screen.getByRole('button', { name: 'Dismiss network status' }).className).toContain('h-11')
})

test('the theme switch shows an icon, not a letter', () => {
  render(<ThemeToggle theme="dark" onToggle={() => {}} />)
  const button = screen.getByRole('button', { name: 'Switch to light theme' })
  expect(button.querySelector('svg')).toBeTruthy()
  expect(button.textContent).toBe('Light')
})
