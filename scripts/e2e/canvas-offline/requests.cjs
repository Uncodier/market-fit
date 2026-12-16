const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {createHash} = require('node:crypto')
const ids = require('./identity.json')
const origin = 'https://127.0.0.1:31907' // Intercepted by Playwright. Nothing listens on this port.
const robotsFramePath = '/robots?instance=new&artifact=true&help=true&helpScreen=canvasEditor'
const title = 'Field notes'
const width = 1200, height = 420, duration_ms = 4000
const initial = fs.readFileSync(path.join(__dirname, 'composition.html'), 'utf8')
const fixtureDocument = '<!doctype html><html lang="en" style="--font-inter:system-ui"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Offline Canvas acceptance</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/fixture.css"><link rel="stylesheet" href="/modules.css"></head><body class="font-sans"><div id="root" data-private-typography></div><script src="/fixture.js"></script></body></html>'

// Entire HTTP surface is allowlisted. Never continue a network request (even to localhost).
// The only mutable storage is one run-owned in-memory HTML revision; browser
// sessionStorage remains real so the editor exercises its normal operation slot.
async function install(context, bundle) {
  const state = {html: initial, version: 1, reads: 0, lists: [], writes: [], errors: [], library: [], thumbnails: new Map()}
  const api = `/api/canvases/${ids.id}`
  const permissions = {edit: true, create: true, delete: true}
  const metadata = () => ({id: ids.id, title, width, height, duration_ms, head_version: state.version, archived_at: null})
  await context.routeWebSocket('**/*', ws => { state.errors.push('Unexpected WebSocket'); ws.close() })
  await context.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url()), pathname = url.pathname
    // Deny workers using the browser's document policy, not Playwright's
    // serviceWorkers:'block' init script (it reads a forbidden getter in opaque frames).
    const respond = (contentType, body, policy = "worker-src 'none'; connect-src 'self'; frame-src 'self'; object-src 'none'") => route.fulfill({contentType, body, headers: {
      'cache-control': 'no-store', ...(contentType === 'text/html' && {'content-security-policy': policy}),
    }})
    const json = data => respond('application/json', JSON.stringify(data))
    try {
      // WebKit also intercepts local object URL reads. Allow the browser
      // to resolve its own Blob; this scheme cannot make a network request.
      if (url.protocol === 'blob:' && req.method() === 'GET' &&
          new RegExp(`^(?:${origin.replaceAll('.', '\\.')}|null)/[a-f\\d-]{36}$`, 'i').test(url.pathname)) return await route.continue()
      assert.equal(url.origin, origin, 'External request blocked')
      if (req.method() === 'GET') {
        if (state.robotsFrameFixture && url.href === origin + robotsFramePath) {
          assert.ok(req.isNavigationRequest() && req.resourceType() === 'document', 'Expected a Robots frame navigation')
          assert.equal(req.frame().parentFrame()?.url(), `${origin}/canvas/${ids.id}`, 'Only the fixture editor may embed Robots')
          if (state.robotsFrameFixture === 'normal-turn') return await respond('text/html', fixtureDocument,
            "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src data:; worker-src 'none'")
          assert.equal(state.robotsFrameFixture, 'empty')
          return await respond('text/html', '<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">')
        }
        if (['/canvas', `/canvas/${ids.id}`, '/embedded', ...Object.keys(ids.demos).map(id => `/canvas/${id}`)].includes(pathname)) {
          return await respond('text/html', fixtureDocument)
        }
        if (pathname === '/fixture.js') return await respond('text/javascript', bundle.js)
        if (pathname === '/fixture.css' || pathname === '/modules.css') return await respond('text/css', pathname === '/fixture.css' ? bundle.css : bundle.modules)
      }
      if (req.method() === 'POST' && pathname.startsWith('/rest/v1/rpc/')) {
        assert.deepEqual(req.postDataJSON(), {p_site_id: ids.site})
        if (pathname.endsWith('/read_workspace_screen_scope')) return await json({site_id: ids.site, actor_id: ids.actor, role: 'owner', blocked_screens: [], location_restricted: false, canvas_features: {editor: true, media: false, assistant: !!state.assistant}})
        if (pathname.endsWith('/current_user_location_access')) return await json({site_id: ids.site, role: 'owner', revision: 1, restricted_location_ids: []})
      }
      if (req.method() === 'POST' && pathname === '/api/robots/instance/assistant' && state.assistant) {
        assert.equal(req.frame().url(), origin + robotsFramePath)
        assert.equal(req.headers().authorization, 'Bearer offline-only')
        const body = req.postDataJSON(), address = {instance_id:body.instance_id,user_log_id:body.request_id}
        const data = {...await state.assistant(body), ...address}
        return await respond('text/event-stream', `event: accepted\ndata: ${JSON.stringify({type:'accepted',success:true,...address})}\n\nevent: completed\ndata: ${JSON.stringify({type:'completed', success:true, data})}\n\n`)
      }
      assert.equal(req.headers()['x-canvas-expected-site'], ids.site, `Missing workspace scope on ${url.protocol} ${pathname}`)
      assert.equal(req.headers()['x-canvas-expected-actor'], ids.actor, `Missing actor scope on ${url.protocol} ${pathname}`)
      if (req.method() === 'GET' && pathname === '/api/canvases/library-assets') {
        const query = url.searchParams.get('query'); assert.notEqual(query, null)
        return await json({items:state.library.filter(a=>a.name.toLowerCase().includes(query.toLowerCase())),next:null,can_upload:false})
      }
      if (req.method() === 'GET' && state.thumbnails.has(pathname)) return await respond('image/webp', state.thumbnails.get(pathname))
      if (req.method() === 'GET' && pathname === '/api/canvases') {
        const query = url.searchParams.get('query'), status = url.searchParams.get('status')
        assert.equal(url.searchParams.get('limit'), '24'); assert.ok(['active','archived'].includes(status)); assert.notEqual(query, null)
        state.lists.push({query, status})
        return await json({items: status === 'active' && title.toLowerCase().includes(query.toLowerCase()) ? [{...metadata(), updated_at: '2026-01-01T12:00:00Z'}] : [], permissions, next_cursor: null})
      }
      if (req.method() === 'GET' && pathname === api && !url.search) {
        state.reads++
        return await json({...metadata(), version: state.version, html: state.html, bytes: Buffer.byteLength(state.html), sha256: createHash('sha256').update(state.html).digest('hex'), runtime_version: '1', permissions: {...permissions, restore: true}})
      }
      if (req.method() === 'POST' && pathname === `${api}/commands`) {
        const {action, expected_version, html} = req.postDataJSON(), key = req.headers()['idempotency-key']
        assert.equal(action, 'replace'); assert.equal(expected_version, state.version); assert.equal(typeof html, 'string')
        assert.match(key, /^[a-f0-9-]{36}$/); assert.ok(!state.writes.includes(key)); assert.notEqual(html, state.html, 'Redundant save')
        state.writes.push(key); state.html = html; state.version++
        return await json({canvas_id: ids.id, version: state.version, saved: true, changed: true, editor_path: `/canvas/${ids.id}?version=${state.version}`})
      }
      assert.fail(`Unexpected ${req.method()} ${pathname}`)
    } catch (e) {
      state.errors.push(e.message); await route.abort()
    }
  })
  return state
}
module.exports = {install, origin, robotsFramePath, title, ids, width, height}
