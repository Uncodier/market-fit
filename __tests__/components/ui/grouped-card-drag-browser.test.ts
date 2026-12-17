/** @jest-environment node */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { chromium, type Browser } from 'playwright'

// Mount the real board, grouping code, React and DnD sensors offline. Only decorative UI and the save transport are fixtures.
function fixtureScript() {
  const source = (name: string) => ts.transpileModule(readFileSync(path.join(process.cwd(), name), 'utf8'), {
    fileName: name, compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
  }).outputText
  const library = (name: string, file: string) => readFileSync(path.join(path.dirname(require.resolve(`${name}/package.json`)), file), 'utf8')
  const modules = {
    react: library('react', 'cjs/react.production.js'), 'react/jsx-runtime': library('react', 'cjs/react-jsx-runtime.production.js'),
    'react-dom': library('react-dom', 'cjs/react-dom.production.js'), 'react-dom/client': library('react-dom', 'cjs/react-dom-client.production.js'),
    scheduler: library('scheduler', 'cjs/scheduler.production.js'), '@hello-pangea/dnd': library('@hello-pangea/dnd', 'dist/dnd.min.js'),
    '@/lib/collections/grouping': source('lib/collections/grouping.ts'), './grouped-card-drag': source('app/components/ui/grouped-card-drag.tsx'),
    board: source('app/components/ui/collection-grouping-board.tsx'), '@/app/components/ui/icons': 'exports.GripHorizontal=()=>null',
    './badge': 'exports.Badge="span"', './button': 'exports.Button="button"', './grouping-selector': '', '@/app/hooks/use-collection-grouping': '',
    '@/app/context/LocalizationContext': 'exports.useLocalization=()=>({t:key=>key})', sonner: 'exports.toast={error:()=>document.body.dataset.error="true"}',
  }
  return `(() => { const modules=${JSON.stringify(modules)}, cache=new Map();
    function req(id){ if(!Object.hasOwn(modules,id)) throw Error('Unexpected dependency '+id); if(cache.has(id))return cache.get(id).exports;
      const m={exports:{}}; cache.set(id,m); new Function('module','exports','require',modules[id])(m,m.exports,req); return m.exports }
    const React=req('react'), h=React.createElement, Board=req('board').CollectionGroupingBoard, group=req('@/lib/collections/grouping').groupCollection;
    function Fixture(){ const [rows,set]=React.useState([{id:'a',value:'low'},{id:'b',value:'high'},{id:'c',value:'low'}]);
      const groups=group(rows,{getValue:r=>r.value==='low'?'Baja':'Alta'});
      return h(Board,{groups,getKey:r=>r.id,renderCard:r=>h('button',{onClick:()=>document.body.dataset.opened=r.id},r.id),
        move:{getTarget:r=>r.value,save:async(row,target)=>{document.body.dataset.attempt=row.id+':'+target;
          if(document.body.dataset.reject)throw Error('conflict'); set(prev=>prev.map(r=>r.id===row.id?{...r,value:target}:r))}}}) }
    req('react-dom/client').createRoot(document.querySelector('main')).render(h(Fixture)); })()`
}

describe('moving a grouped Kanban card in Chromium', () => {
  let browser: Browser
  let script: string
  beforeAll(async () => { script = fixtureScript(); browser = await chromium.launch() })
  afterAll(async () => { await browser?.close() })
  it.each([['mouse', false], ['mouse', true], ['keyboard', false]] as const)('saves the raw value with %s and keeps the original on rejection (%s)', async (sensor, reject) => {
    const page = await browser.newPage({ viewport: { width: 900, height: 480 } })
    try {
      await page.setContent(`<style>main>div>div{display:flex;gap:16px}section{width:260px}header{height:55px}
        [data-rfd-droppable-id]{min-height:180px;padding:10px;background:#eee}[data-rfd-draggable-id]{height:52px;background:white;margin:4px}</style><main></main>`)
      await page.addScriptTag({ content: script })
      if (reject) await page.evaluate(() => { document.body.dataset.reject = 'true' })
      const source = page.locator('[data-rfd-drag-handle-draggable-id="a"]')
      const target = page.getByRole('region', { name: 'Alta' })
      await source.waitFor()
      const from = (await source.boundingBox())!, to = (await target.locator('[data-rfd-droppable-id]').boundingBox())!
      if (sensor === 'keyboard') {
        await source.focus()
        await page.keyboard.press('Space')
        await page.waitForFunction(() => !!document.querySelector('[data-rfd-draggable-id="a"][style*="fixed"]'))
        await page.keyboard.press('ArrowLeft')
        await page.keyboard.press('Space')
      } else {
        await page.mouse.move(from.x + 12, from.y + 8)
        await page.mouse.down()
        await page.mouse.move(from.x + 30, from.y + 8, { steps: 5 })
        await page.waitForFunction(() => !!document.querySelector('[data-rfd-draggable-id="a"][style*="fixed"]'))
        await page.mouse.move(to.x + 60, to.y + 32, { steps: 24 })
        await page.mouse.up()
      }
      await page.waitForFunction(() => document.body.dataset.attempt === 'a:high')
      const expected = reject ? page.getByRole('region', { name: 'Baja' }) : target
      await expected.getByRole('button', { name: 'a', exact: true }).waitFor()
      expect(await page.locator('body').getAttribute('data-error')).toBe(reject ? 'true' : null)
      expect(await page.locator('body').getAttribute('data-opened')).toBeNull()
    } finally { await page.close() }
  }, 15_000)
})