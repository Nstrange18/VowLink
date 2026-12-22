import { render, screen, within } from '@testing-library/react'
import { createRequire } from 'node:module'
import { expect, test, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import LandingPage from './LandingPage'
import { PLANS, DESIGNS } from '../components/landing/landingContent'

vi.mock('@iconify/react', () => ({ Icon: () => null }))
vi.mock('../utils/features', () => ({ vendorMarketplaceEnabled: false }))

const require = createRequire(import.meta.url)
const { PLAN_PRICES_NGN } = require('../../../server/utils/planPricing.js')
const { EVENT_PLAN_LIMITS } = require('../../../server/utils/eventPlans.js')

const renderPage = () => render(<MemoryRouter><LandingPage /></MemoryRouter>)

test('plan facts on the landing page match the server', () => {
  for (const plan of PLANS) {
    expect(plan.price).toBe(PLAN_PRICES_NGN[plan.tier])
    expect(plan.people).toBe(EVENT_PLAN_LIMITS[plan.tier].guests)
    expect(plan.gallery).toBe(EVENT_PLAN_LIMITS[plan.tier].galleryPhotos)
  }
})

test('the hero speaks to every occasion and its calls to action work', () => {
  renderPage()
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Big moments deserve more than an invitation.')
  const hero = screen.getByRole('heading', { level: 1 }).closest('section')
  expect(within(hero).getByRole('link', { name: /Create your event/ }).getAttribute('href')).toBe('/signup')
  expect(within(hero).getByRole('link', { name: /Explore invitation designs/ }).getAttribute('href')).toBe('#designs')
  expect(screen.getAllByRole('link', { name: 'Log in' })[0].getAttribute('href')).toBe('/admin/login')
  for (const id of ['designs', 'how-it-works', 'event-day', 'pricing', 'questions']) expect(document.getElementById(id)).not.toBeNull()
})

test('pricing shows the approved plans, per event, with One-Send sold separately', () => {
  renderPage()
  const pricing = document.getElementById('pricing')
  for (const text of ['₦1,500', '₦2,000', '₦5,000', 'Up to 20 people', 'Up to 100 people', 'Up to 500 people', 'All 88 invitation designs', 'Guest CSV import and export', 'Manual WhatsApp sharing from your own WhatsApp'])
    expect(within(pricing).getAllByText(text).length).toBeGreaterThan(0)
  expect(within(pricing).getAllByText('per event')).toHaveLength(3)
  expect(pricing.textContent).toMatch(/One-Send.*needs Pro and credits bought separately/)
})

test('nothing outdated or switched off is advertised', () => {
  renderPage()
  const text = document.body.textContent
  expect(text).not.toMatch(/Your wedding\.|Couple login|Start with Classic|availability varies by plan/i)
  // The vendor marketplace only appears when its feature switch is on.
  expect(screen.queryByText('Vendor marketplace')).toBeNull()
  expect(screen.queryByRole('link', { name: 'Vendors' })).toBeNull()
  // Every design image has a description.
  expect(screen.getAllByRole('img').filter(img => img.closest('.vl-design-rail'))).toHaveLength(DESIGNS.length)
})

test('signed-in links go to Your events, also for an original wedding account', async () => {
  const { getStoredSession } = await import('../components/landing/getLandingSession')
  localStorage.setItem('token', 'x')
  localStorage.setItem('user', JSON.stringify({ _id: '1', email: 'a@example.test', partner1Name: 'A', partner2Name: 'B' }))
  expect(getStoredSession().dashboardPath).toBe('/events')
  localStorage.clear()
})
