// Smoke test for the compiled site. It builds the app, serves that build the way Vercel does
// (real files, then index.html for every other address) and opens it in headless Chrome.
//
//   npm run smoke        public pages only; needs no server or database
//   npm run smoke:full   also starts the synthetic QA API and walks sign-in, dashboard,
//                        invitations, RSVP, marketplace and Super Admin (needs mongod)
//
// --dist=<folder> checks a folder that is already built. CHROME_PATH picks the browser.
//
// It fails on an uncaught exception, a missing asset or a blank page. Nothing leaves this
// computer: Chrome can only reach 127.0.0.1, and the QA API holds fresh synthetic data.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const client = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const full = process.argv.includes('--full')
const givenDist = process.argv.find(arg => arg.startsWith('--dist='))?.slice(7)
const OFFSET = 730, API_PORT = 5057 + OFFSET
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'vowlink-smoke-'))
const cleanups = []
const PASSWORD = 'EventsLocalOnly123!' // Synthetic QA accounts only; see event-local-qa.cjs.

function run(command, args, options) {
  const child = spawn(command, args, { windowsHide: true, ...options })
  let output = ''
  child.stdout?.on('data', data => { output += data }); child.stderr?.on('data', data => { output += data })
  return { child, output: () => output, done: new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', resolve) }) }
}

async function build() {
  if (givenDist) return path.resolve(givenDist)
  const dist = path.join(work, 'dist')
  // These win over any .env file, so the build can never point at a real server.
  const env = { ...process.env, NODE_ENV: 'production', VITE_API_URL: '/api', VITE_PUBLIC_SITE_URL: '', VITE_PAYSTACK_PUBLIC_KEY: '', VITE_VENDOR_MARKETPLACE_ENABLED: full ? 'true' : 'false' }
  const job = run(process.execPath, [path.join(client, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', dist, '--emptyOutDir'], { cwd: client, env })
  if (await job.done !== 0) throw new Error(`The build failed.\n${job.output().slice(-2000)}`)
  return dist
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg' }
async function serve(dist) {
  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, 'http://local').pathname)
    if (/^\/(api|qa-media)\//.test(pathname)) {
      if (!full) { res.writeHead(503, { 'content-type': 'application/json' }); return res.end('{"message":"No API in this check."}') }
      const upstream = http.request({ host: '127.0.0.1', port: API_PORT, path: req.url, method: req.method, headers: req.headers }, reply => { res.writeHead(reply.statusCode, reply.headers); reply.pipe(res) })
      upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end() })
      return req.pipe(upstream)
    }
    // Vercel adds its own analytics files when it hosts the site; they are not in the build.
    if (pathname.startsWith('/_vercel/')) { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end() }
    let file = path.join(dist, pathname)
    if (!file.startsWith(dist)) { res.writeHead(403); return res.end() }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      if (path.extname(pathname)) { res.writeHead(404); return res.end('Missing file') }
      file = path.join(dist, 'index.html')
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }); res.end(fs.readFileSync(file))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  cleanups.push(() => { server.closeAllConnections(); server.close() })
  return `http://127.0.0.1:${server.address().port}`
}

async function startApi() {
  const job = run(process.execPath, ['scripts/event-local-qa.cjs', `--port-offset=${OFFSET}`, '--no-web', '--ephemeral'], { cwd: path.resolve(client, '../server') })
  cleanups.push(async () => { job.child.kill(); await Promise.race([job.done, wait(5000)]) })
  let exited = false
  job.done.then(() => { exited = true }, () => { exited = true })
  for (let i = 0; i < 360 && !job.output().includes('API and replica set ready'); i++) {
    if (exited) throw new Error(`The QA API did not start.\n${job.output().slice(-1500)}`)
    await wait(500)
  }
  const find = expression => { const match = expression.exec(job.output()); if (!match) throw new Error(`The QA API did not print ${expression}`); return match[1] }
  return { event: find(/^wedding: \S+\/events\/([a-f0-9]{24}) /m), token: find(/^wedding: .*\/event-invite\/([a-f0-9]{48})/m) }
}

const chromePath = () => [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(file => file && fs.existsSync(file))

// A few DevTools commands are enough here, so the project needs no browser-testing package.
async function openBrowser(origin) {
  const binary = chromePath()
  if (!binary) throw new Error('Chrome was not found. Set CHROME_PATH.')
  const job = run(binary, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${path.join(work, 'profile')}`, '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-extensions',
    '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1', '--window-size=1280,900', ...(process.platform === 'linux' ? ['--no-sandbox', '--disable-dev-shm-usage'] : []), 'about:blank'])
  cleanups.push(async () => { job.child.kill(); await Promise.race([job.done, wait(5000)]) })
  let address
  for (let i = 0; i < 120 && !address; i++) { address = /ws:\/\/127\.0\.0\.1:(\d+)\//.exec(job.output())?.[1]; if (!address) await wait(250) }
  if (!address) throw new Error('Chrome did not start.')
  const target = (await (await fetch(`http://127.0.0.1:${address}/json/list`)).json()).find(item => item.type === 'page')
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
  let id = 0
  const pending = new Map(), problems = [], posts = [], requests = new Map()
  socket.onmessage = ({ data }) => {
    const { id: reply, result, error, method, params } = JSON.parse(data)
    if (reply) { const job = pending.get(reply); pending.delete(reply); if (error) job.reject(new Error(error.message)); else job.resolve(result); return }
    if (method === 'Runtime.exceptionThrown') problems.push(`Uncaught: ${(params.exceptionDetails.exception?.description || params.exceptionDetails.text).split('\n').slice(0, 2).join(' ')}`)
    if (method === 'Network.requestWillBeSent') { requests.set(params.requestId, params.request.url); if (params.request.postData) posts.push({ url: params.request.url, body: params.request.postData }) }
    if (method === 'Network.responseReceived') {
      const { url, status } = params.response
      if (url.startsWith(origin) && !/^\/(api|qa-media)\//.test(new URL(url).pathname) && status >= 400) problems.push(`Missing file: ${new URL(url).pathname} (${status})`)
    }
    if (method === 'Network.loadingFailed' && !params.canceled && ['Script', 'Stylesheet'].includes(params.type) && requests.get(params.requestId)?.startsWith(origin)) problems.push(`Could not load ${requests.get(params.requestId)}`)
  }
  const send = (method, params = {}) => new Promise((resolve, reject) => { pending.set(++id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })) })
  const evaluate = async expression => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text)
    return result.value
  }
  for (const domain of ['Page', 'Runtime', 'Network']) await send(`${domain}.enable`)
  const until = async (expression, what) => {
    for (let i = 0; i < 80; i++) { if (await evaluate(`Boolean(${expression})`).catch(() => false)) return; await wait(250) }
    throw new Error(`${what} did not appear. The page shows: ${JSON.stringify((await evaluate('document.body.innerText')).slice(0, 160))}`)
  }
  const see = text => until(`document.body.innerText.toLowerCase().includes(${JSON.stringify(text.toLowerCase())})`, `“${text}”`)
  const button = text => `[...document.querySelectorAll('button, a, [role=button]')].find(item => !item.disabled && item.getClientRects().length && item.textContent.trim().toLowerCase().startsWith(${JSON.stringify(text.toLowerCase())}))`
  return {
    problems, posts, evaluate, until, see,
    go: async route => { await send('Page.navigate', { url: origin + route }) },
    refresh: () => send('Page.reload'),
    click: async text => { await until(button(text), `A “${text}” button`); await evaluate(`${button(text)}.click()`) },
    fill: async (selector, value) => { await until(`document.querySelector(${JSON.stringify(selector)})`, selector); await evaluate(`(() => { const field = document.querySelector(${JSON.stringify(selector)}); field.focus(); field.select?.() })()`); await send('Input.insertText', { text: value }) },
    where: () => evaluate('location.pathname'),
    signOut: () => evaluate('localStorage.clear()'),
  }
}

async function main() {
  const dist = await build()
  const origin = await serve(dist)
  const seed = full ? await startApi() : null
  const page = await openBrowser(origin)
  let failed = 0
  const step = async (label, action) => {
    page.problems.length = 0
    let reason = ''
    try {
      await action()
      await page.until("document.getElementById('root').innerText.trim().length > 20", 'Page content')
      await wait(400)
    } catch (error) { reason = error.message }
    const found = [reason, ...new Set(page.problems)].filter(Boolean)
    if (found.length) failed += 1
    console.log(`${found.length ? 'FAIL' : 'ok  '} ${label}${found.map(item => `\n       ${item}`).join('')}`)
  }
  const visit = (label, route, text) => step(label, async () => { await page.go(route); await page.see(text) })
  const reload = (label, text) => step(label, async () => { await page.refresh(); await wait(300); await page.see(text) })
  const signIn = async (email, text) => {
    await page.signOut(); await page.go('/admin/login')
    await page.fill('#login-email', email); await page.fill('input[type=password]', PASSWORD); await page.click('Sign in'); await page.until("location.pathname !== '/admin/login'", 'The signed-in page'); await page.see(text)
  }
  const token = seed?.token || 'a1'.repeat(24)

  await visit('Home page', '/', 'VowLink')
  await reload('Home page after a refresh', 'VowLink')
  for (const [route, text] of [['/features', 'VowLink'], ['/pricing', 'pricing'], ['/templates', 'template'], ['/privacy', 'privacy'], ['/terms', 'terms'], ['/signup', 'account'], ['/admin/login', 'Sign in'], ['/no-such-page', 'VowLink']]) await visit(`Direct visit to ${route}`, route, text)
  await step('An event link from WhatsApp moves to the event invitation', async () => {
    page.posts.length = 0
    await page.go(`/invite/${token}`); await page.until(`location.pathname === '/event-invite/${token}'`, 'The event address')
    await wait(800)
    if (page.posts.some(post => post.body.includes(token) || post.url.includes(`/analytics/`))) throw new Error('The guest link was sent to visit tracking.')
  })
  await step('Leaving an event invitation does not pass the guest link on', async () => {
    page.posts.length = 0
    await page.evaluate("location.assign('/')"); await page.until("location.pathname === '/' && document.getElementById('root').innerText.length > 200", 'Home page')
    await wait(800)
    if (await page.evaluate(`document.referrer.includes('${token}')`) || page.posts.some(post => post.body.includes(token))) throw new Error('The guest link is visible to the next page or to visit tracking.')
  })
  if (!full) await step('A wedding link stays on the wedding address', async () => { await page.go('/invite/ada-and-tobi-x7k2'); await wait(800); if (await page.where() !== '/invite/ada-and-tobi-x7k2') throw new Error('The address changed.') })

  if (full) {
    await step('A wedding link opens the wedding invitation', async () => { await page.go('/invite/synthetic-legacy-qa'); await page.see('cordially invited to the wedding of'); if (await page.where() !== '/invite/synthetic-legacy-qa') throw new Error('The address changed.') })
    await reload('Wedding invitation after a refresh', 'cordially invited to the wedding of')
    await step('Published event invitation from its WhatsApp link', async () => { await page.go(`/invite/${token}`); await page.see('Order of the day'); if (await page.where() !== `/event-invite/${token}`) throw new Error('The address is wrong.') })
    await step('Guest replies to the invitation', async () => {
      await page.click('RSVP'); await page.until("document.querySelector('dialog[open] form')", 'The RSVP form')
      await page.fill('dialog[open] [name=guestName]', 'Smoke Guest'); await page.fill('dialog[open] [name=phone]', '08030000000')
      await page.evaluate("document.querySelector('dialog[open] form').requestSubmit()")
      await page.see('Update response')
    })
    await step('The reply is still there after a refresh', async () => { await page.refresh(); await wait(500); await page.see('Update response') })
    await step('Organizer signs in', () => signIn('journey-qa@example.test', 'Your events'))
    await reload('Organizer stays signed in after a refresh', 'Your events')
    await visit('Event dashboard by direct link', `/events/${seed.event}`, 'Synthetic wedding')
    await reload('Event dashboard after a refresh', 'Synthetic wedding')
    for (const [view, text] of [['guests', 'Confirmed wedding guest'], ['schedule', 'Church ceremony'], ['invitation', 'Synthetic wedding'], ['whatsapp', 'WhatsApp'], ['plan', 'Pro']]) {
      if (view === 'schedule') await step('Event schedule', async () => { await page.go(`/events/${seed.event}/schedule`); await page.until("[...document.querySelectorAll('input')].some(item => item.value === 'Church ceremony')", 'The schedule') })
      else await visit(`Event ${view}`, `/events/${seed.event}/${view}`, text)
    }
    await visit('Vendor marketplace', '/vendors', 'Find vendors for your event')
    await step('Vendor profile', async () => { await page.until("document.querySelector('a[href^=\"/vendors/\"]')", 'A vendor'); await page.evaluate("document.querySelector('a[href^=\"/vendors/\"]').click()"); await page.until("location.pathname.startsWith('/vendors/')", 'The profile address'); await wait(800) })
    await reload('Vendor profile after a refresh', 'synthetic sample vendor')
    await step('Organizers cannot open Super Admin', async () => { await page.go('/super-admin'); await wait(2500); if (await page.evaluate("/total accounts|audit log/i.test(document.body.innerText)")) throw new Error('Super Admin content was shown.') })
    await step('Super Admin signs in', () => signIn('vendor-admin-qa@example.test', 'VowLink'))
    await visit('Super Admin', '/super-admin', 'Overview')
    await reload('Super Admin after a refresh', 'Overview')
  }
  console.log(failed ? `\n${failed} check(s) failed.` : '\nThe compiled site works.')
  return failed ? 1 : 0
}

let code = 1
try { code = await main() } catch (error) { console.error(error.message) }
for (const clean of cleanups.reverse()) await clean()
try { fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }) } catch { /* Chrome can hold its profile briefly on Windows. */ }
process.exit(code)
