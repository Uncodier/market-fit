/** @jest-environment node */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'
import { chromium, webkit } from 'playwright'

// Same tiny TS-to-page harness as editor-pointer-browser. A fresh ephemeral
// context, one intercepted document, real history, no server or app build.
const script = ts.transpileModule(readFileSync(resolve(__dirname,
  '../../app/components/canvas/editor/dirty-traversal.ts'), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
}).outputText
const origin = 'http://127.0.0.1:31907'
const html = '<!doctype html><link rel="icon" href="data:,"><textarea aria-label="Source">base</textarea><div hidden role="alertdialog"><button>Cancel</button><button>Save</button><button>Discard</button></div>'
const setup = `(() => {
  const exports = {}; ${script}
  const area = document.querySelector('textarea'), prompt = document.querySelector('[role=alertdialog]');
  let saved = area.value, resume; window.pops = []; window.writes = 0; window.failures = [];
  // Same URL for two distinct entries. A router would only observe accepted pops.
  history.replaceState({ entry: 'left' }, '', '/same');
  history.pushState({ entry: 'middle' }, '', '/middle');
  history.pushState({ entry: 'right' }, '', '/same');
  addEventListener('popstate', e => pops.push(e.state.entry));
  window.detach = exports.guardDirtyTraversal(() => area.value !== saved, go => {
    resume = go; prompt.hidden = false;
    return () => { prompt.hidden = true; go(false) };
  }, message => failures.push(message));
  prompt.onclick = ({target}) => {
    prompt.hidden = true;
    if (target.textContent === 'Save') { saved = area.value; writes++ }
    if (target.textContent === 'Discard') area.value = saved;
    resume(target.textContent !== 'Cancel');
  };
})()`

describe.each([{ engine: chromium, name: 'Chromium' }, { engine: webkit, name: 'WebKit' }])('$name actual session history', ({ engine }) => {
  test('Back/Forward cancel, save, discard and teardown preserve the exact stack, state and router pops', async () => {
    const browser = await engine.launch({ headless: true }), unexpected: string[] = []
    try {
      const context = await browser.newContext({ serviceWorkers: 'block' })
      await context.route('**/*', route => {
        if (route.request().url() === origin + '/start' && route.request().isNavigationRequest())
          return route.fulfill({ contentType: 'text/html', body: html })
        unexpected.push(route.request().url()); return route.abort()
      })
      const page = await context.newPage(); page.setDefaultTimeout(3000)
      page.on('pageerror', e => unexpected.push(e.message))
      await page.goto(origin + '/start'); await page.addScriptTag({ content: setup })
      const field = page.getByRole('textbox'), dialog = page.getByRole('alertdialog')
      const snapshot = () => page.evaluate('({length: history.length, entries: navigation.entries().map(e => [e.key, e.url])})')
      const stack = await snapshot()
      const here = (entry: string) => page.waitForFunction(key => history.state?.entry === key, entry)
      const pops = () => page.evaluate('pops')
      await page.evaluate(() => history.back()); await here('middle')
      await field.fill('changed')
      // The browser control can remain pending until the choice, unlike history.back().
      const back = page.goBack({ waitUntil: 'commit', timeout: 2000 }).catch(() => null)
      await dialog.waitFor(); expect(await page.evaluate(() => history.state.entry)).toBe('middle')
      await dialog.getByText('Cancel').click(); await back
      expect(await field.inputValue()).toBe('changed')
      expect(await pops()).toEqual(['middle']); expect(await snapshot()).toEqual(stack)
      await page.evaluate(() => history.back()); await dialog.getByText('Save').click(); await here('left')
      await field.fill('throw this away'); await page.evaluate(() => history.forward()); await dialog.waitFor()
      expect(await page.evaluate(() => history.state.entry)).toBe('left')
      await dialog.getByText('Cancel').click(); expect(await field.inputValue()).toBe('throw this away')
      const forward = page.goForward({ waitUntil: 'commit', timeout: 3000 })
      await dialog.getByText('Discard').click(); await forward; await here('middle')
      expect(await field.inputValue()).toBe('changed'); expect(await page.evaluate('writes')).toBe(1)
      await page.evaluate(() => history.back()); await here('left')
      await field.fill('same URL but different entry'); await page.evaluate(() => history.go(2))
      await dialog.getByText('Discard').click(); await here('right')
      expect(await pops()).toEqual(['middle', 'left', 'middle', 'left', 'right']); expect(await snapshot()).toEqual(stack)
      await field.fill('after teardown'); await page.evaluate('detach(); history.back()'); await here('middle')
      await page.evaluate(() => history.forward()); await here('right')
      expect(await pops()).toEqual(['middle', 'left', 'middle', 'left', 'right', 'middle', 'right']); expect(await snapshot()).toEqual(stack)
      expect(await page.evaluate('failures')).toEqual([]); expect(unexpected).toEqual([])
    } finally { await browser.close() }
  }, 20000)
})
