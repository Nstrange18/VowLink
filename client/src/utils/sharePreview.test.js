import { createRequire } from 'node:module'
import { afterEach, expect, test, vi } from 'vitest'
import clientPreview from '../../api/share-preview.js'

// Vercel can deploy either copy, depending on the project's root folder.
const rootPreview = createRequire(import.meta.url)('../../../api/share-preview.js')
const token = 'a1b2'.repeat(12)
const open = async (handler, slug) => {
  const out = { headers: {} }
  const res = { setHeader: (name, value) => { out.headers[name] = value }, status: code => { out.code = code; return res }, send: body => { out.body = body; return res } }
  await handler({ query: { slug }, headers: { host: 'vowlink.test' } }, res)
  return out
}
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks() })

test.each([['client', clientPreview], ['root', rootPreview]])('%s preview keeps event tokens private and wedding previews working', async (_name, handler) => {
  vi.stubEnv('VITE_API_URL', 'https://api.test/api')
  vi.stubEnv('VITE_PUBLIC_SITE_URL', '')
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ userId: { partner1Name: 'Ada "<b>', partner2Name: 'Tobi' } }) }))
  vi.stubGlobal('fetch', fetch)

  const event = await open(handler, token)
  expect(fetch).not.toHaveBeenCalled(); expect(log).not.toHaveBeenCalled()
  expect(event.body).toContain('You are invited'); expect(event.body).not.toContain('Wedding')
  expect(event.body.match(new RegExp(token, 'g'))).toHaveLength(1)
  expect(event.body).toContain(`/event-invite/${token}`)
  expect(event.headers['Referrer-Policy']).toBe('no-referrer')

  const wedding = await open(handler, 'ada-and-tobi-x7k2')
  expect(fetch).toHaveBeenCalledWith('https://api.test/api/invitations/slug/ada-and-tobi-x7k2')
  expect(wedding.body).toContain('Ada &quot;&lt;b&gt; &amp; Tobi')
  expect(wedding.body).toContain('https://vowlink.test/invite/ada-and-tobi-x7k2')

  expect((await open(handler, '"</script><script>alert(1)')).body).not.toContain('<script>alert(1)')
})
