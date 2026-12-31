const assert = require('node:assert/strict')
const { expect } = require('@playwright/test')
const { siteId, instanceId } = require('./history-data.cjs')

const origin = 'http://127.0.0.1:32911'
const fields = {
  instance_log_history: 'id,instance_id,site_id,user_id,trusted_user_action,log_type,level,message,details,tool_name,parent_log_id,created_at,details_deferred',
  instance_log_file_receipts: 'instance_id,site_id,created_at,file_id,name,version,archive_url,download_url',
  instance_log_execution_details: 'id,site_id,instance_id,message,log_type,tool_name,details,tool_args,tool_result,screenshot_base64',
}

// A closed network: record and hold even valid reads until the test authorizes the exact query.
async function historyNetwork(page, js, css) {
  const html = `<!doctype html><title>Offline Robots history</title><style>${css}</style><div id="root"></div><script src="/fixture.js"></script>`
  const errors = [], reads = []
  let consumed = 0, expectedFailureUrl
  page.on('pageerror', error => errors.push(error.stack || error.message))
  page.on('console', message => {
    if (message.type() !== 'error') return
    if (expectedFailureUrl === message.location().url && /503/.test(message.text())) return
    errors.push(message.text())
  })
  await page.context().routeWebSocket('**/*', socket => {
    errors.push(`Unexpected WebSocket: ${socket.url()}`)
    return socket.close()
  })
  await page.context().route('**/*', route => {
    const request = route.request(), url = new URL(request.url())
    if (request.method() === 'GET' && url.origin === origin) {
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: html })
      if (url.pathname === '/fixture.js') return route.fulfill({ contentType: 'text/javascript', body: js })
      if (Object.keys(fields).some(table => url.pathname === `/rest/v1/${table}`)) {
        reads.push({ route, url }); return
      }
    }
    errors.push(`Unexpected ${request.method()} ${url}`)
    return route.abort()
  })
  async function next(table, params) {
    await expect.poll(() => errors.length ? errors : reads.length).toBe(consumed + 1)
    const { route, url } = reads[consumed++]
    assert.equal(url.pathname, `/rest/v1/${table}`)
    if (table === 'instance_log_history' || table === 'instance_log_file_receipts') {
      assert.equal(route.request().headers()['x-robot-instance'], instanceId)
    }
    const q = new URLSearchParams(url.search)
    assert.deepEqual(q.get('select')?.split(',').sort(), fields[table].split(',').sort())
    q.delete('select')
    const exact = new URLSearchParams({ site_id: `eq.${siteId}`, instance_id: `eq.${instanceId}`, ...params })
    assert.deepEqual([...q].sort(), [...exact].sort(), `unexpected filters on ${table}`)
    return {
      ok: json => route.fulfill({ json }),
      unavailable() {
        expectedFailureUrl = url.href
        return route.fulfill({ status: 503, json: { code: 'unavailable', message: 'Fixture unavailable' } })
      },
    }
  }
  return {
    goto: () => page.goto(`${origin}/?instance=${instanceId}&site=${siteId}`),
    files: () => next('instance_log_file_receipts', { order: 'created_at.asc,id.asc', offset: '0', limit: '500' }),
    history: () => next('instance_log_history', { order: 'created_at.desc,id.desc', limit: '100',
      or: '(log_type.neq.error,details->>execution_mode.is.null,details->>execution_mode.neq.requirement,details->>event_key.is.null,' +
        'and(details->>event_key.not.like."cloud-cycle-error:*",details->>event_key.not.like."cycle-error:*",details->>event_key.not.like."admission-error:*"))' }),
    details: rows => next('instance_log_execution_details', { id: `in.(${rows.map(row => row.id).join(',')})`, limit: String(rows.length) }),
    async settled() {
      // Allow mount effects and their fetches to settle. A pending extra read must fail, not be served accidentally.
      await page.waitForLoadState('networkidle', { timeout: 3_000 })
      assert.deepEqual(errors, [])
      assert.equal(reads.length, consumed, 'unexpected duplicate or eager read')
    },
  }
}

module.exports = historyNetwork