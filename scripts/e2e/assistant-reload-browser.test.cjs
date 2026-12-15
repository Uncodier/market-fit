// Run with: node --test scripts/e2e/assistant-reload-browser.test.cjs
// Synthetic executor and row, real React send hook, storage, retry and SSE code.
const { before, test } = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const { chromium, webkit, expect } = require('@playwright/test')
const bundle = require('./assistant-reload-fixture/bundle.cjs')

let js
before(async () => { js = await bundle() })
const draft = 'Run the isolated assistant check'
const idleWindow = 5 * 60_000

async function fixture(t, mode) {
  const state = { posts: [], reads: [], status: mode === 'idle' ? 'running' : null, stream: null }
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self'")
    if (req.method === 'POST') {
      let body = ''
      for await (const chunk of req) body += chunk
      const post = { path: url.pathname, ...JSON.parse(body) }
      state.posts.push(post)
      if (post.path === '/api/robots/instance/assistant') {
        state.stream = res
        res.writeHead(200, { 'Content-Type': 'text/event-stream' })
        res.write(mode === 'idle' ? 'event: accepted\ndata: {"type":"accepted","success":true}\n\n' : ': open\n\n')
        return // Active until navigation or test cleanup; never emit completion on this stream.
      }
    }
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html' })
      return res.end('<!doctype html><title>Loopback assistant</title><div id="root"></div><script src="/fixture.js"></script>')
    }
    if (req.method === 'GET' && url.pathname === '/fixture.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(js)
    }
    res.writeHead(404); res.end()
  })
  await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok))
  t.after(() => { server.closeAllConnections(); return new Promise(ok => server.close(ok)) })
  return { state, origin: `http://127.0.0.1:${server.address().port}` }
}

function readFixtureRow(state, query) {
  state.reads.push(query)
  const original = state.posts[0]
  const match = original && query.table === 'instance_logs' && query.log_type === 'user_action' &&
    query['details->>request_id'] === original.request_id && query['details->>prompt_source'] === 'assistant_route' &&
    query.trusted_user_action === true && query.user_id === 'fixture-actor' &&
    query.site_id === original.site_id && query.instance_id === original.instance_id
  return match && state.status ? { instance_id: original.instance_id, status: state.status } : null
}

for (const [engine, launcher] of Object.entries({ chromium, webkit })) {
  for (const mode of ['before-acceptance', 'idle']) {
    test(`${engine}: reload ${mode}, re-enter same draft, reconcile original with one POST`, { timeout: 45_000 }, async t => {
      const { origin, state } = await fixture(t, mode)
      const browser = await launcher.launch()
      try {
        const page = await browser.newPage({ serviceWorkers: 'block' })
        const errors = []
        page.on('pageerror', error => errors.push(`${page.url()}: ${error.stack}`))
        await page.exposeFunction('readFixtureRow', query => readFixtureRow(state, query))
        await page.route(url => url.origin !== origin, route => route.abort())
        await page.clock.install({ time: '2026-01-01T00:00:00Z' })
        await page.goto(origin)
        await page.clock.pauseAt('2026-01-01T01:00:00Z')
        const send = page.getByRole('button', { name: 'Send' })
        const input = page.getByRole('textbox', { name: 'Draft' })
        const phase = page.locator('#phase')
        const request = page.locator('#request')
        const notice = page.locator('#notice')
        await input.fill(draft)
        await send.click()
        await expect.poll(() => state.posts.length).toBe(1)
        const original = state.posts[0]
        assert.equal(original.message, draft)
        assert.ok(original.request_id)
        assert.equal(original.site_id, 'fixture-site')
        assert.equal(original.instance_id, 'fixture-instance')
        if (mode === 'idle') {
          await expect(page.locator('#accepted')).toHaveText('true')
          await page.clock.fastForward(46_000)
          await expect(page.locator('#returned')).toHaveText('1')
          await expect(phase).toHaveText('waiting')
          await expect(notice).toBeEmpty()
        } else {
          await expect(page.locator('#accepted')).toHaveText('false')
          await expect(page.locator('#returned')).toHaveText('0')
        }
        assert.equal(state.reads.length, 0, 'a quiet stream must not trigger an early status read')
        assert.equal(state.stream.destroyed, false, 'fixture connection closed before reload')
        await page.reload()
        await expect(request).toHaveText(original.request_id)
        await expect(phase).toHaveText('waiting')
        await input.fill(draft)
        await send.click() // An enabled button calls the real handleSendMessage, not a UI-only lock.
        await expect(page.locator('#returned')).toHaveText('1')
        await expect(request).toHaveText(original.request_id)
        // The idle case has already spent 46 seconds of this window before reload.
        await page.clock.fastForward(idleWindow - (mode === 'idle' ? 46_000 : 0) - 1_000)
        await expect(phase).toHaveText('waiting')
        await expect(notice).toBeEmpty()
        assert.equal(state.reads.length, 0, 'neither a fresh reload nor a duplicate click should read status')
        assert.equal(state.posts.length, 1, 'a duplicate draft must not trigger another POST')

        if (mode === 'before-acceptance') {
          // Let the receipt become stale while another actor owns the tab.
          await page.goto(`${origin}/?other`)
          await expect(phase).toHaveText('none')
          await page.clock.fastForward(idleWindow + 1_000)
          await expect(request).toBeEmpty()
          assert.equal(state.reads.length, 0, 'another actor must not look up this turn')
          await page.goto(origin)
          await expect(request).toHaveText(original.request_id)
        }
        await page.clock.fastForward(2_000) // Cross the original deadline (already stale on actor return).
        const firstResult = mode === 'idle' ? 'running' : 'unknown'
        await expect(phase).toHaveText(firstResult)
        await expect(notice).toBeEmpty()
        assert.equal(state.reads.length, 1)

        state.status = 'completed'
        await page.clock.fastForward(idleWindow - 3_000)
        await expect(phase).toHaveText(firstResult)
        assert.equal(state.reads.length, 1, 'non-terminal results must not start a burst of reads')
        await page.clock.fastForward(3_001)
        await expect(phase).toHaveText('completed')
        await expect(request).toHaveText(original.request_id)
        await expect(notice).toBeEmpty()
        await page.clock.fastForward(idleWindow)
        assert.equal(state.reads.length, 2, 'automatic status reads should stop at completion')
        await page.reload()
        await expect(phase).toHaveText('none')
        assert.deepEqual(errors, [])
        assert.deepEqual(state.posts.map(p => p.request_id), [original.request_id])
        assert.ok(state.reads.every(q => q['details->>request_id'] === original.request_id && q.user_id === 'fixture-actor'))
      } finally { await browser.close() }
    })
  }
}