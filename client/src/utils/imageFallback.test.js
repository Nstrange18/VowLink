import { expect, test } from 'vitest'
import { applyImageFallback, installImageFallback, IMAGE_PLACEHOLDER } from './imageFallback'

test('a broken image gets the placeholder once, keeps its alt text, and opted-out images are left alone', () => {
  installImageFallback(window)
  const image = document.createElement('img')
  image.alt = 'Couple photo'; image.setAttribute('srcset', 'missing.webp 2x'); image.src = 'http://localhost/missing.webp'
  document.body.appendChild(image)
  image.dispatchEvent(new Event('error'))
  expect(image.getAttribute('src')).toBe(IMAGE_PLACEHOLDER)
  expect(image.hasAttribute('srcset')).toBe(false)
  expect(image.alt).toBe('Couple photo')
  expect(applyImageFallback(image)).toBe(false) // never loops
  const optOut = document.createElement('img'); optOut.dataset.noFallback = ''; optOut.src = 'http://localhost/x.png'
  document.body.appendChild(optOut); optOut.dispatchEvent(new Event('error'))
  expect(optOut.getAttribute('src')).toBe('http://localhost/x.png')
})
