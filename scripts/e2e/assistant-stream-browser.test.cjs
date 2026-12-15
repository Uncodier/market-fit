// Standalone transport contract: real browser fetch/ReadableStream + loopback HTTP.
// No app server, cookies, external provider, generated model output or QA credentials.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const { chromium, webkit } = require('playwright')

const modules = new Map(['api-event-stream', 'request-timeout'].map(name => {
  const source = fs.readFileSync(path.resolve(__dirname, '../../app/services', `${name}.ts`), 'utf8')
  return [`/${name}`, ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText]
}))
const frame = type => `event: ${type}\r\ndata: ${JSON.stringify({ type, success: true })}\r\n\r\n`

for (const [engine, launcher] of Object.entries({ chromium, webkit })) {
  test(`${engine}: acceptance is not completion and idle handoff keeps the HTTP connection open`, { timeout: 30_000 }, async t => {
    const posts = []
    const disconnected = []
    let finish
    const server = http.createServer((req, res) => {
      if (req.method === 'GET' && req.url === '/') return res.end('<!doctype html><title>Stream contract</title>')
      if (req.method === 'GET' && modules.has(req.url)) {
        res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(modules.get(req.url))
      }
      if (req.method === 'POST' && req.url === '/turn') {
        posts.push(req.headers['x-test-turn'])
        res.on('close', () => { if (!res.writableFinished) disconnected.push(req.headers['x-test-turn']) })
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' })
        // Fragment a frame across writes. Finish only after the browser observed acceptance.
        const accepted = frame('accepted')
        res.write(accepted.slice(0, 11)); setTimeout(() => res.write(accepted.slice(11)), 10)
        finish = mode => {
          if (mode === 'dropped') return res.destroy()
          res.end(['completed', 'idle'].includes(mode) ? frame('completed') : '')
        }
        return
      }
      res.writeHead(404); res.end()
    })
    await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok))
    t.after(() => { server.closeAllConnections(); return new Promise(ok => server.close(ok)) })
    const browser = await launcher.launch({ headless: true })
    try {
      const page = await browser.newPage()
      const origin = `http://127.0.0.1:${server.address().port}`
      await page.goto(origin)
      for (const mode of ['completed', 'eof', 'dropped', 'idle']) {
        if (mode === 'idle') await page.clock.install()
        await page.evaluate(async mode => {
          const { consumeApiEventStream } = await import('/api-event-stream')
          window.acceptances = 0
          window.result = null
          const response = await fetch('/turn', { method: 'POST', headers: { 'x-test-turn': mode } })
          window.body = response.body
          window.pending = consumeApiEventStream(response, () => { window.acceptances++ })
            .then(result => { window.result = result; return result })
        }, mode)
        await page.waitForFunction(() => window.acceptances === 1, null, { timeout: 5000 })
        assert.equal(await page.evaluate(() => window.result), null)
        if (mode === 'idle') await page.clock.fastForward(46_000)
        else finish(mode)
        await page.waitForFunction(() => window.result !== null, null, { timeout: 5000 })
        const result = await page.evaluate(() => window.result)
        assert.equal(result.success, mode === 'completed')
        if (mode === 'idle') {
          assert.equal(result.error.code, 'ASSISTANT_STREAM_IDLE')
          assert.equal(result.retryable, false)
          assert.equal(await page.evaluate(() => window.body.locked), true)
          finish(mode)
          await page.waitForFunction(() => !window.body.locked)
          assert.equal(disconnected.includes('idle'), false)
          assert.deepEqual(await page.evaluate(() => window.result), result)
        } else if (mode !== 'completed') {
          assert.equal(result.retryable, false)
          assert.ok(['ASSISTANT_STREAM_INCOMPLETE', 'ASSISTANT_STREAM_INTERRUPTED'].includes(result.error.code))
        }
      }
      assert.deepEqual(posts, ['completed', 'eof', 'dropped', 'idle'])
    } finally { await browser.close() }
  })
}