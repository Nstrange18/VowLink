import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import InvitationScene from './InvitationScene'

const event = { type: 'birthday', shared: { title: 'Party' } }

describe('InvitationScene photo backdrop', () => {
  it('shows the organizer photo behind the page only when it is given', () => {
    const plain = render(<InvitationScene event={event} template="minimalist" />)
    expect(plain.container.querySelector('.scene-photo')).toBeNull()
    plain.unmount()
    const withPhoto = render(<InvitationScene event={event} template="minimalist" photo="https://example.test/p.jpg" />)
    expect(withPhoto.container.querySelector('.scene-photo').getAttribute('src')).toBe('https://example.test/p.jpg')
    expect(withPhoto.container.querySelector('.invite-scene').className).toContain('has-photo')
  })
})
