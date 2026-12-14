/** @jest-environment node */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'
import { chromium, webkit } from 'playwright'

// Exercise real tab storage and fetch across document destruction. Serve only
// these client modules and their installed Zod dependency; no server listens.
const root = resolve(__dirname, '../..'), pane = '/app/components/screen-assistant/', origin = 'http://127.0.0.1:31907'
const modules = new Map<string, string>()
for (const key of ['contract','turn-reference','private-turn','pending-turns'].map(s => pane + s).concat([
  '/lib/canvas/screen-outcome','/lib/canvas/screen-context','/lib/canvas/contracts','/lib/http/read-limited-request-body',
])) {
  const file = key.endsWith('/contracts') ? key + '/index.ts' : key + '.ts'
  modules.set(key, ts.transpileModule(readFileSync(root + file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText)
}
const actorId = '00112233-4455-4677-8899-000000000001', siteId = '00112233-4455-4677-8899-000000000002'
const resourceId = '00112233-4455-4677-8899-000000000003', instanceId = '00112233-4455-4677-8899-000000000004'
const binding = { actorId, siteId, resourceId, screen: 'assets', readOnly: true }
const html = `<!doctype html><link rel="icon" href="data:,"><script type="importmap">{"imports":{"@/":"/","zod":"/zod/index.js"}}</script>
<script type="module">import * as journal from '${pane}pending-turns'; import {readPrivateTurn} from '${pane}private-turn';
import {turnLocator} from '${pane}turn-reference'; import {freezeEnvelope} from '${pane}contract';
Object.assign(window, {journal, readPrivateTurn, turnLocator, freezeEnvelope, binding:${JSON.stringify(binding)}})</script>`

test.each([{ engine: chromium, name: 'Chromium' }, { engine: webkit, name: 'WebKit' }])('$name reload reconciles private Q&A with only its original first-send reference', async ({ engine }) => {
  const browser = await engine.launch(), errors: string[] = [], posts: Record<string, unknown>[] = []
  try {
    const context = await browser.newContext({ serviceWorkers: 'block' })
    await context.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url()), path = url.pathname
      if (url.origin === origin && req.method() === 'GET') {
        if (path === '/') return route.fulfill({ contentType: 'text/html', body: html })
        if (modules.has(path)) return route.fulfill({ contentType: 'text/javascript', body: modules.get(path) })
        if (/^\/zod\/(?:[\w-]+\/)*[\w-]+\.js$/.test(path)) return route.fulfill({ contentType: 'text/javascript',
          body: readFileSync(root + '/node_modules/zod/dist/esm/' + path.slice(5)) })
      }
      if (url.origin === origin && path === '/api/robots/instance/assistant' && req.method() === 'POST') {
        const data = req.postDataJSON(); posts.push(data)
        if (req.headers()['x-canvas-expected-actor'] !== actorId || req.headers()['x-canvas-expected-site'] !== siteId) errors.push('Wrong actor/site')
        if (posts.length === 1) return route.abort('failed') // A lost reply is not evidence of failure or permission to resend.
        return route.fulfill({ status: posts.length === 2 ? 202 : 200, json: { success: posts.length > 2, replayed: true,
          status: posts.length === 2 ? 'running' : 'completed', request_id: data.request_id, instance_id: instanceId,
          screen_key: 'assets', resource: { kind: 'asset', id: resourceId } } })
      }
      errors.push(`Unexpected ${req.method()} ${path}`); return route.abort()
    })
    const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message))
    await page.goto(origin); await page.waitForFunction('!!window.journal')
    await page.evaluate(`(async () => {const hint={schema_version:1,screen_key:'assets',resource:{kind:'asset',id:binding.resourceId},selection:[],view:{mode:'library'}};
      const input=freezeEnvelope(binding,{label:'private label',hint},'private test prompt',undefined,false); journal.rememberTurn(binding,turnLocator(input));
      await readPrivateTurn(binding.actorId,input,new AbortController().signal).catch(()=>{})})()`)
    expect(posts).toHaveLength(1); expect(posts[0]).toMatchObject({ message: 'private test prompt', screen_read_only: true })
    expect(await page.evaluate('JSON.stringify(sessionStorage)')).not.toMatch(/private test prompt|private label|selection|message/)
    await page.reload(); await page.waitForFunction('!!window.journal'); expect(posts).toHaveLength(1)
    expect(await page.evaluate(`journal.pendingTurn({...binding,actorId:'${instanceId}'})`)).toBeNull()
    const check = `readPrivateTurn(binding.actorId,journal.pendingTurn(binding),new AbortController().signal)`
    expect(await page.evaluate(`${check}.catch(e=>e.message)`)).toContain('still running')
    expect(await page.evaluate(`${check}.then(reply=>{journal.settleTurn(binding,journal.pendingTurn(binding));return reply})`))
      .toMatchObject({ instanceId, replayed: true })
    const ref = { screen_status: true, site_id: siteId, request_id: posts[0].request_id }
    expect(posts.slice(1)).toEqual([ref, ref]); expect(await page.evaluate('sessionStorage.length')).toBe(0); expect(errors).toEqual([])
  } finally { await browser.close() }
}, 30_000)