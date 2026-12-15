// Explicit component-level browser acceptance. Not part of Jest or any live E2E suite.
const fs = require('node:fs/promises')
const path = require('node:path')
const assert = require('node:assert/strict')

async function main() {
  const args = process.argv.slice(2)
  const cases = ['demo-assistant','robots-embed','assistant-turn','collection','shared','timeline','playback-shortcut','reorder','track-scroll','stage-drag','shelf','demo-stage','insert-image-shape','inspector','overlays']
  const focus = args.find(a => a.startsWith('--case='))?.slice(7)
  if (!args.includes('--offline') || (args.includes('--chrome') && args.includes('--webkit')) ||
      args.some(a => !['--offline','--chrome','--webkit', ...cases.map(name => `--case=${name}`)].includes(a)) ||
      args.filter(a => a.startsWith('--case=')).length > 1) {
    throw Error(`Usage: node scripts/e2e/canvas-offline/run.cjs --offline [--chrome | --webkit] [--case=${cases.join('|')}]`)
  }
  const {chromium, webkit} = require('@playwright/test')
  const {install} = require('./requests.cjs')
  const dir = await fs.mkdtemp('/tmp/canvas-acceptance-')
  console.log(`Evidence: ${dir}`)
  const bundle = await require('./bundle.cjs')()
  const browser = args.includes('--webkit') ? await webkit.launch() : await chromium.launch({
    ...(args.includes('--chrome') && {channel:'chrome'}), args:['--disable-background-networking'],
    ignoreDefaultArgs:['--hide-scrollbars'], // Exercise painted native scrollbars in headless Chromium as well.
  })
  const results = {engine:browser.browserType().name(), browser:browser.version(), react:require('react/package.json').version, playwright:require('playwright/package.json').version, cases:[]}
  try {
    for (const name of focus ? [focus] : cases) {
      const context = await browser.newContext({viewport:{width:1440,height:900},deviceScaleFactor:1, locale:'en-US',timezoneId:'UTC'})
      const state = await install(context,bundle), page = await context.newPage()
      const result = {name, measurements:[], images:[], errors:state.errors}; results.cases.push(result)
      page.on('pageerror',e=>state.errors.push(`Page error: ${e.message}`))
      page.on('console',m=>{if (m.type()==='error') state.errors.push(`Console error: ${m.text()}`)})
      page.setDefaultTimeout(5000); page.setDefaultNavigationTimeout(12000)
      const shot = async (label,loc=page) => {
        const target = path.join(dir, `${label}.png`)
        await loc.screenshot({path:target,animations:'disabled',timeout:10000}); result.images.push(target)
      }
      try {
        await require(`./${name}.cjs`)({page,state,shot,measure: values=>result.measurements.push(values)})
        assert.deepEqual(state.errors,[]); result.status='PASS'
      } catch (e) {
        result.status='FAIL'; result.failure=e.message
        await shot(`failure-${name}`).catch(err=>state.errors.push(`Capture: ${err.message}`)); process.exitCode=1
      } finally { await context.close() }
      console.log(JSON.stringify(result,null,2))
    }
  } finally {
    await browser.close(); await fs.writeFile(path.join(dir,'results.json'),JSON.stringify(results,null,2)+'\n',{mode:0o600})
  }
}
main().catch(e=>{console.error(e.message); process.exitCode=1})
