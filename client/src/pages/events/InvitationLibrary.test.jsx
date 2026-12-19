import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cwd } from 'node:process'
import { useState } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import EventInvitationCard from './EventInvitationCard'
import InvitationGallery from './InvitationGallery'
import { CATEGORIES, INVITATION_TEMPLATES, MOODS, headlineSize, recommendTemplates } from './invitationTemplates'
import { imageError } from './invitationImage'

const base = { shared: { title: 'DevMeet Techies', eventDate: '2027-01-10', startTime: '13:00', timezone: 'Africa/Lagos', locationState: 'specified', locationName: 'Grand Ballroom', locationAddress: 'Lagos', format: 'physical' } }
const custom = { ...base, type: 'custom', host: { hostName: 'Nwuba Allen', customCategory: 'Tech Event' } }
const wedding = { ...base, type: 'wedding', shared: { ...base.shared, title: 'Ada & Tobi' }, wedding: { partner1Name: 'Ada', partner2Name: 'Tobi' } }
const settings = { template: 'blank', accent: '#26303f', message: 'Join us', font: 'modern', layout: 'centered', imagery: 'none', tone: 'light', photo: null, mood: null }
const contracts = readFileSync(resolve(cwd(), '../server/utils/eventInvitationContracts.js'), 'utf8')
const originalsFile = readFileSync(resolve(cwd(), '../server/utils/originalInvitationDesigns.js'), 'utf8')

beforeAll(() => { HTMLDialogElement.prototype.showModal ||= function showModal() { this.open = true }; HTMLDialogElement.prototype.close ||= function close() { this.open = false } })

describe('design library', () => {
  it('keeps the original artwork on invitations published before the refresh', () => {
    const look = (template, artwork, event = wedding) => { const { container, unmount } = render(<EventInvitationCard poster event={event} settings={{ ...settings, template, imagery: 'motif', font: 'classic', artwork }} />); const card = container.querySelector('article'); const result = { classic: card.classList.contains('art-classic'), html: card.innerHTML }; unmount(); return result }
    expect(look('floral', 'classic')).toMatchObject({ classic: true }); expect(look('floral', 'classic').html).not.toContain('motif-painted')
    expect(look('floral', 'refreshed').html).toContain('motif-painted'); expect(look('floral', undefined).classic).toBe(false)
    expect(look('atelier', 'classic').html).toContain('motif-flourish'); expect(look('atelier', 'refreshed').html).toContain('deco-fan')
    expect(look('laurel', 'classic').html).toContain('motif-rule'); expect(look('laurel', 'refreshed').html).toContain('motif-seal')
    expect(look('confetti', 'classic', custom).html).not.toContain('party-top'); expect(look('confetti', 'refreshed', custom).html).toContain('party-top')
    expect(look('minimalist', 'classic').html).not.toContain('motif-hairline'); expect(look('minimalist', 'refreshed').html).toContain('motif-hairline')
    // Designs that were not refreshed ignore the setting.
    expect(look('sanctuary', 'classic').classic).toBe(false)
  })
  it('lists every design, mood and preset the server accepts', () => {
    const listed = name => [...contracts.match(new RegExp(`const ${name} = Object\\.freeze\\(\\[([\\s\\S]*?)\\]\\)`))[1].matchAll(/"([\w-]+)"/g)].map(match => match[1])
    // The 40-design library, then the original wedding designs with the plans they need.
    expect(INVITATION_TEMPLATES.filter(template => !template.original).map(template => template.id).sort()).toEqual(listed('LIBRARY_TEMPLATES').sort())
    const originals = Object.fromEntries([...originalsFile.matchAll(/\["(original-[\w-]+)", "(free|plus|pro)"\]/g)].map(match => [match[1], match[2]]))
    expect(Object.fromEntries(INVITATION_TEMPLATES.filter(template => template.original).map(template => [template.id, template.tier]))).toEqual(originals)
    expect(Object.keys(originals)).toHaveLength(46)
    expect(MOODS.map(([id]) => id).sort()).toEqual(listed('INVITATION_MOODS').sort())
    for (const { preset, moods } of INVITATION_TEMPLATES) {
      expect(listed('INVITATION_FONTS')).toContain(preset.font); expect(listed('INVITATION_LAYOUTS')).toContain(preset.layout)
      expect(listed('INVITATION_IMAGERY')).toContain(preset.imagery); expect(listed('INVITATION_TONES')).toContain(preset.tone)
      expect(preset.accent).toMatch(/^#[0-9a-f]{6}$/); moods.forEach(mood => expect(listed('INVITATION_MOODS')).toContain(mood))
    }
  })
  it('files every design under one browsing category', () => {
    const keys = CATEGORIES.map(([key]) => key)
    for (const template of INVITATION_TEMPLATES) expect(keys).toContain(template.category)
    const count = key => INVITATION_TEMPLATES.filter(template => template.category === key && !template.own).length
    expect(count('original')).toBe(46)
    expect(count('universal')).toBeGreaterThanOrEqual(8); expect(count('technology')).toBeGreaterThanOrEqual(8)
    // The finished library: 40 designs across six shelves.
    expect(['universal', 'technology', 'wedding', 'birthday', 'heritage', 'graduation'].map(count)).toEqual([11, 8, 8, 6, 4, 3])
    expect(INVITATION_TEMPLATES.filter(template => !template.own && !template.original)).toHaveLength(40)
    const universal = ['signature-line', 'paper-cut', 'ticket', 'terrazzo', 'bauhaus', 'postcard', 'aurora', 'big-date']
    for (const id of universal) expect(INVITATION_TEMPLATES.find(template => template.id === id)).toMatchObject({ category: 'universal', fits: ['all'] })
  })
  it('draws original wedding designs from their original artwork and colours, for any event', () => {
    const { container } = render(<EventInvitationCard poster event={custom} settings={{ ...settings, template: 'original-burgundy-velvet-filigree', ...INVITATION_TEMPLATES.find(t => t.id === 'original-burgundy-velvet-filigree').preset }} />)
    expect(container.querySelector('.front-face.is-original img.art-painted').getAttribute('src')).toBe('/templates/Burgundy%20Velvet%20Filigree.webp')
    expect(container.querySelector('.front-face.is-original').style.getPropertyValue('--o-names')).toMatch(/^#/i)
    expect(container.querySelector('.card-names').textContent).toContain('DevMeet Techies')
    // Animated themes are drawn as shapes, not pictures.
    const { container: stars } = render(<EventInvitationCard poster event={wedding} settings={{ ...settings, template: 'original-stardust' }} />)
    expect(stars.querySelectorAll('.orig-star').length).toBeGreaterThan(4)
    expect(stars.querySelector('.f-names.is-couple')).toBeTruthy()
  })
  it('suggests at most three originals, after the library designs that suit the event', () => {
    for (const event of [wedding, custom]) expect(recommendTemplates(event).slice(0, 9).filter(({ template }) => template.original).length).toBeLessThanOrEqual(3)
    expect(recommendTemplates(wedding)[0].template.original).toBeFalsy()
  })
  it('suggests by event name, then by a chosen mood, and never hides a design', () => {
    expect(recommendTemplates(custom)[0].template.id).toBe('neon-grid')
    expect(recommendTemplates(custom)[0].reason).toBe('Suits your event name')
    expect(recommendTemplates(wedding)[0].template.moods).toContain('romantic')
    const plain = { ...custom, shared: { title: 'Our get-together' }, host: {} }
    for (const [mood] of MOODS) expect(recommendTemplates(plain, { mood })[0].template.moods).toContain(mood)
    expect(recommendTemplates(plain)).toHaveLength(INVITATION_TEMPLATES.length - 1)
    expect(recommendTemplates(plain, { hasPhoto: true })[0].template.id).toBe('photo-story')
  })
  it('steps long names down until the longest word fits', () => {
    const box = { size: 98, width: 420, height: 112, lh: 1, k: 0.47 }
    expect(headlineSize('Ada', box)).toBe(98)
    const long = headlineSize('Chukwuebuka-Emmanuel', box)
    expect(long).toBeLessThan(60); expect(long * 0.47 * 20).toBeLessThanOrEqual(425)
  })
})

describe('every design', () => {
  it.each(INVITATION_TEMPLATES.map(template => [template.name, template]))('%s carries the event, and its poster carries nothing personal', (_name, template) => {
    const guest = { guestName: 'Chidimma Private', greeting: 'Dear Chidimma,', customMessage: 'A private note' }
    const values = { ...settings, ...template.preset, template: template.id }
    const { container, unmount } = render(<EventInvitationCard event={wedding} settings={values} guest={guest}><button>RSVP</button></EventInvitationCard>)
    expect(container.textContent).toContain('Ada'); expect(container.textContent).toContain('Tobi'); expect(container.textContent).toContain('Grand Ballroom')
    expect(container.textContent).toContain('Dear Chidimma,'); expect(container.textContent).toContain('A private note'); expect(screen.getByRole('button', { name: 'RSVP' })).toBeTruthy()
    expect(container.querySelectorAll('h2')).toHaveLength(1)
    unmount()
    const poster = render(<EventInvitationCard poster event={wedding} settings={values} guest={guest}><button>RSVP</button></EventInvitationCard>)
    if (template.front) expect(poster.container.querySelector('button')).toBeNull()
    expect(poster.container.textContent).not.toMatch(/Chidimma|private note/)
  })
  it('keeps the event details readable under an uploaded flyer', () => {
    const { container } = render(<EventInvitationCard event={custom} settings={{ ...settings, template: 'artwork', photo: { url: 'https://img.example/flyer.png' } }} guest={{ guestName: 'Sam' }} />)
    expect(screen.getByRole('img', { name: 'Invitation artwork for DevMeet Techies' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'DevMeet Techies' })).toBeTruthy(); expect(container.textContent).toContain('Grand Ballroom')
  })
  it('falls back to the drawn artwork when a photo cannot load', () => {
    const { container } = render(<EventInvitationCard event={custom} settings={{ ...settings, template: 'golden-hour', photo: { url: 'https://img.example/gone.png' } }} guest={{ guestName: 'Sam' }} />)
    fireEvent.error(container.querySelector('.f-photo img'))
    expect(container.querySelector('.f-photo')).toBeNull(); expect(container.querySelector('.sun')).not.toBeNull()
  })
})

describe('gallery', () => {
  function Gallery({ onArtwork = vi.fn() }) {
    const [values, setValues] = useState(settings)
    return <><span id="b-template">Template</span><output>{JSON.stringify(values)}</output><InvitationGallery event={custom} values={values} onChoose={template => setValues(current => ({ ...current, ...template.preset, template: template.id }))} onMood={mood => setValues(current => ({ ...current, mood }))} onArtwork={onArtwork} /></>
  }
  const values = () => JSON.parse(document.querySelector('output').textContent)
  it('previews this event, filters by mood and keeps the rest of the invitation when a design is chosen', () => {
    render(<Gallery />)
    expect(screen.getByRole('radio', { name: 'Neon Grid template' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /See all 40 designs and 46 originals/ }))
    const dialog = screen.getByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'All' }))
    expect(within(dialog).getAllByRole('radio')).toHaveLength(86)
    expect(within(dialog).getAllByText('DevMeet Techies', { selector: '.card-names, .card-names *' }).length).toBeGreaterThanOrEqual(86)
    // Universal sits beside Recommended, and a category narrows without locking any design away.
    const sections = within(dialog).getByRole('group', { name: 'Browse designs' })
    expect([...sections.querySelectorAll('button')].slice(0, 3).map(button => button.firstChild.textContent)).toEqual(['Recommended', 'Universal', 'All'])
    fireEvent.click(within(sections).getByRole('button', { name: /^Universal/ }))
    expect(within(dialog).getAllByRole('radio').length).toBe(INVITATION_TEMPLATES.filter(template => template.category === 'universal' && !template.own).length)
    expect(within(dialog).getByRole('radio', { name: 'Ticket Stub template' })).toBeTruthy()
    fireEvent.click(within(sections).getByRole('button', { name: /^Wedding/ }))
    expect(within(dialog).getByRole('radio', { name: 'Floral template' })).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Romantic' }))
    expect(within(dialog).queryByRole('radio', { name: 'Neon Grid template' })).toBeNull()
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Modern Romance template' }))
    expect(values()).toMatchObject({ template: 'modern-romance', message: 'Join us', font: 'signature' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use Modern Romance' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('offers an optional mood on custom events and can clear it', () => {
    render(<Gallery />)
    fireEvent.click(screen.getByRole('button', { name: 'Professional' })); expect(values().mood).toBe('professional')
    fireEvent.click(screen.getByRole('button', { name: 'Professional' })); expect(values().mood).toBeNull()
  })
})

it('explains a failed image in plain words', () => {
  expect(imageError(new Error('SecurityError: tainted'), { template: 'neon-grid' })).toMatch(/Neon Grid design could not be turned into an image/)
  expect(imageError(Object.assign(new Error('Your photo could not be loaded.'), { friendly: true }), { template: 'neon-grid' })).toBe('Your photo could not be loaded.')
})
