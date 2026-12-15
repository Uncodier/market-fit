// Node 22: node --test scripts/e2e/robots-lazy-history-browser.test.cjs
const { before, test } = require('node:test')
const assert = require('node:assert/strict')
const { chromium, webkit, expect } = require('@playwright/test')
const historyBundle = require('./robots-lazy-history-fixture/history-bundle.cjs')

// Virtual loopback origin: no listening server, env, auth, or external requests.
const origin = 'http://127.0.0.1:32911'
const instanceId = '11111111-1111-4111-8111-111111111111'
const siteId = '22222222-2222-4222-8222-222222222222'
const fileId = '33333333-3333-4333-8333-333333333333'
const scope = { instance_id: instanceId, site_id: siteId }
const created_at = '2026-01-01T00:00:00Z'
const receipt = { ...scope, created_at, tool_name: 'write_cloud_file', tool_result: {
  instance_id: instanceId, file_id: fileId, version: 1, name: 'saved-note.txt',
  archive_url: `/api/robots/instance/${instanceId}/cloud-files/${fileId}?version=1&format=zip`,
} }
const row = { ...scope, created_at, id: '44444444-4444-4444-8444-444444444444',
  log_type: 'agent_action', level: 'info', message: 'Persisted message' }
const html = '<!doctype html><title>Offline Robots history</title><div id="root"></div><script src="/fixture.js"></script>'
let js
before(async () => { js = await historyBundle() })

for (const [name, engine] of Object.entries({ webkit, chromium })) {
  test(`${name}: cold chat settles after a single history GET; refresh reads the updated row`, { timeout: 30_000 }, async () => {
    const browser = await engine.launch()
    try {
      const page = await browser.newPage({ serviceWorkers: 'block' })
      const reads = [], errors = []
      let persistedRow = row
      let pendingFirstPage
      page.on('pageerror', error => errors.push(error.message))
      page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
      await page.context().routeWebSocket('**/*', socket => {
        errors.push(`Unexpected WebSocket: ${socket.url()}`)
        return socket.close()
      })
      await page.context().route('**/*', route => {
        const request = route.request(), url = new URL(request.url()), q = url.searchParams
        if (request.method() === 'GET' && url.origin === origin) {
          if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: html })
          if (url.pathname === '/fixture.js') return route.fulfill({ contentType: 'text/javascript', body: js })
          if (url.pathname === '/rest/v1/instance_logs' && q.get('instance_id') === `eq.${instanceId}`) {
            if (q.get('site_id') === `eq.${siteId}` && q.get('tool_name')?.startsWith('in.') && !q.get('select')?.includes('message')) {
              reads.push('files')
              return route.fulfill({ json: [receipt] })
            }
            if ((!q.has('site_id') || q.get('site_id') === `eq.${siteId}`) &&
                q.get('select')?.split(',').includes('message') && q.get('limit') === '100') {
              reads.push('history')
              if (!pendingFirstPage) { pendingFirstPage = route; return } // Held until subscription.
              return route.fulfill({ json: [persistedRow] })
            }
          }
        }
        errors.push(`Unexpected ${request.method()} ${url.pathname}${url.search}`)
        return route.abort()
      })

      await page.goto(`${origin}/?instance=${instanceId}&site=${siteId}`)
      const chat = page.getByRole('region', { name: 'Chat history' })
      await expect(page.getByRole('list', { name: 'Cloud files' })).toHaveText(receipt.tool_result.name)
      await expect(chat).toHaveCount(0)
      assert.deepEqual(reads, ['files'], 'mounting the workspace must not load chat history')

      await page.getByRole('button', { name: 'Open chat' }).click()
      await expect(chat.getByRole('status')).toBeVisible()
      await expect.poll(() => reads).toEqual(['files', 'history'])
      await page.waitForFunction(id => window.robotsHistorySubscription?.filter === `instance_id=eq.${id}`, instanceId)
      const finished = page.waitForEvent('requestfinished', request => request === pendingFirstPage.request())
      await pendingFirstPage.fulfill({ json: [persistedRow] })
      await finished
      assert.deepEqual(reads, ['files', 'history'])
      assert.deepEqual(errors, [])
      await expect(chat, 'one history GET completed after subscription; the chat must leave loading').toHaveAttribute('aria-busy', 'false')
      await expect(chat.getByRole('listitem')).toHaveText([row.message])

      persistedRow = { ...row, message: 'Updated persisted message' }
      await chat.getByRole('button', { name: 'Refresh history' }).click()
      await expect(chat.getByRole('listitem')).toHaveText([persistedRow.message])
      await expect(chat).toHaveAttribute('aria-busy', 'false')
      assert.equal(new URL(pendingFirstPage.request().url()).searchParams.get('site_id'), `eq.${siteId}`)
      assert.deepEqual(reads, ['files', 'history', 'history'], 'refresh should only read the first page once')
      assert.deepEqual(errors, [])
    } finally { await browser.close() }
  })
}