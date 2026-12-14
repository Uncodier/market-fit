const {expect} = require('@playwright/test')
const {origin} = require('./requests.cjs')
const {button,box,inWidth,theme} = require('./browser.cjs')

// At a larger text size the same labels no longer fit. Select a hidden tab via
// the real portal menu, then check its promotion into the visible strip.
async function selectOverflow(page,list,overflowLabel,name) {
  const tab = list.getByRole('tab',{name,exact:true}), more = button(list,overflowLabel)
  await expect(more).toBeVisible(); await expect(tab).toHaveCount(0)
  await expect.poll(async () => {
    const [strip,trigger] = await Promise.all([box(list),box(more)])
    return Math.max(strip.x-trigger.x,trigger.x+trigger.width-strip.x-strip.width)
  }).toBeLessThanOrEqual(1)
  const [strip,trigger] = await Promise.all([box(list),box(more)])
  await more.click(); await page.getByRole('menuitem',{name,exact:true}).click()
  await expect(tab).toHaveAttribute('aria-selected','true')
  return {strip,trigger}
}

module.exports = async function demoAssistant({page,shot,measure}) {
  const apiRequests = []
  page.on('request', req => { if (/\/(api|rest)\//.test(req.url())) apiRequests.push(req.url()) })
  await page.goto(`${origin}/canvas/ca000001-0000-4000-8000-000000000001`)
  const pane = page.getByRole('complementary', {name:'Robots assistant'})
  await expect(pane.getByRole('log', {name:'Demo Robots conversation'})).toBeVisible()
  await expect(pane.getByLabel('Demo assistant message')).toBeDisabled()
  const send = pane.getByRole('button', {name:'Send',exact:true})
  await expect(send).toBeVisible()
  await expect(send).toBeDisabled()
  const timeline = page.getByRole('region', {name:'Timeline'})
  await expect(timeline).toBeVisible()
  const editor = page.getByRole('region', {name:'Canvas editor'})
  const project = editor.getByRole('complementary', {name:'Project sidebar'})
  for (const dark of [false,true]) {
    const {bg} = await theme(page,dark)
    for (const area of [editor,project,timeline,pane]) {
      await expect(area).toHaveCSS('background-color',bg)
    }
    await shot(`canvas-demo-surfaces-${dark ? 'dark' : 'light'}`)
  }
  await theme(page,false)
  const bar = page.getByRole('group',{name:'Viewer controls'}), tabs = bar.getByRole('tablist',{name:'Editor view'})
  const layer = button(timeline,'Headline'), commands = ['Undo edit','Redo edit','Save now'].map(name=>button(bar,name))
  await expect(page.getByLabel('Selected layer',{exact:true})).toHaveCount(0)
  const [strip,bounds,...commandBoxes] = await Promise.all([tabs,bar,...commands].map(box))
  expect(Math.abs((strip.x+strip.width/2)-(bounds.x+bounds.width/2))).toBeLessThanOrEqual(1)
  for (const [i,b] of commandBoxes.entries()) {
    expect(b.x+b.width).toBeLessThanOrEqual((commandBoxes[i+1]??strip).x+1)
    expect(Math.abs(b.y+b.height/2-strip.y-strip.height/2)).toBeLessThanOrEqual(1)
  }
  await layer.click()
  const selection = pane.getByRole('button', {name: /^Using selection: Headline/})
  const details = pane.getByText('layer: headline', {exact:true})
  await expect(selection).toHaveAttribute('aria-expanded', 'false')
  await expect(details).toBeHidden()
  await selection.press('Enter')
  await expect(selection).toHaveAttribute('aria-expanded', 'true')
  await expect(details).toBeVisible()
  await selection.click()
  await expect(selection).toHaveAttribute('aria-expanded', 'false')
  await expect(details).toBeHidden()
  await expect(send).toBeDisabled()
  await shot('canvas-demo-assistant')
  const design=tabs.getByRole('tab',{name:'Design'}), source=tabs.getByRole('tab',{name:'Source'})
  const shelf=page.getByRole('complementary',{name:'Project sidebar'})
  const shelfTabs=shelf.getByRole('tablist',{name:'Project panels'}), versions=shelfTabs.getByRole('tab',{name:'Versions'})
  const panel = page.getByRole('tabpanel',{name:'Design',exact:true})
  const [barBox,shelfBox,panelBox] = await Promise.all([bar,shelf,panel].map(box))
  expect(barBox.x).toBeGreaterThanOrEqual(shelfBox.x+shelfBox.width-1)
  expect(Math.abs(barBox.x-panelBox.x)).toBeLessThanOrEqual(1)
  expect(Math.abs(barBox.width-panelBox.width)).toBeLessThanOrEqual(1)
  expect(shelfBox.y).toBeLessThanOrEqual(barBox.y)
  const projectStrip = await box(shelfTabs)
  expect(Math.abs(projectStrip.x+projectStrip.width/2-shelfBox.x-shelfBox.width/2)).toBeLessThanOrEqual(1)
  await expect(tabs.getByRole('tab')).toHaveCount(3); await expect(shelfTabs.getByRole('tab')).toHaveCount(3)
  for (const list of [tabs,shelfTabs]) {
    const style = await list.getByRole('tab',{selected:true}).evaluate(el=>{
      const s=getComputedStyle(el)
      return {bottom:s.borderBottomWidth,top:s.borderTopWidth,fill:s.backgroundColor,list:getComputedStyle(el.closest('[role="tablist"]')).backgroundColor}
    })
    expect(style.bottom).toBe(style.top); expect(style.fill).not.toBe(style.list)
  }
  const assets=shelfTabs.getByRole('tab',{name:'Assets'}); await assets.focus(); await assets.press('End')
  await expect(versions).toBeFocused(); await expect(versions).toHaveAttribute('aria-selected','true')
  const versionTable = shelf.getByRole('tabpanel',{name:'Versions'}).getByRole('table',{name:'Saved versions'})
  await expect(versionTable.getByRole('button',{name:'Compare v2'})).toBeVisible()
  await expect(design).toHaveAttribute('aria-selected','true'); await expect(layer).toHaveAttribute('aria-pressed','true')
  await expect(page.locator('iframe[title="Canvas design stage"]')).toBeVisible()
  await expect(page.getByRole('region',{name:'Timeline'})).toBeVisible(); await shot('history-in-sidebar')
  await design.focus(); await design.press('End'); await expect(source).toHaveAttribute('aria-selected','true')
  await expect(versions).toHaveAttribute('aria-selected','true'); await source.press('Home')
  await expect(design).toBeFocused(); await expect(layer).toHaveAttribute('aria-pressed','true')
  await pane.getByRole('button', {name:'Close assistant'}).click()
  // The topbar Help trigger is outside this isolated editor fixture.
  await expect(pane).toBeHidden()
  await expect(tabs.getByRole('tab',{name:'Design'})).toHaveAttribute('aria-selected','true')
  await expect(layer).toHaveAttribute('aria-pressed','true')
  await assets.click()
  await page.setViewportSize({width:320,height:844})
  // Keep the real panel sizing and let ResizeObserver respond to enlarged rem text.
  await page.evaluate(()=>{ document.documentElement.style.fontSize='200%' })
  const projectOverflow = await selectOverflow(page,shelfTabs,'More project panels','Versions')
  await expect(versionTable).toBeVisible()
  const viewOverflow = await selectOverflow(page,tabs,'More editor views','Source')
  await expect(page.getByRole('textbox',{name:'HTML source'})).toBeVisible()
  await expect(versions).toHaveAttribute('aria-selected','true'); await expect(layer).toHaveAttribute('aria-pressed','true')
  measure({viewer:bounds,tabs:strip,commandBoxes,projectOverflow,viewOverflow})

  // Open a known immutable revision of the same local fixture, without starting
  // live RPC, loading another workspace or showing the head's save status.
  await page.goto(`${origin}/canvas/ca000001-0000-4000-8000-000000000001?version=2`)
  const crumb=page.getByRole('banner').getByRole('navigation',{name:'Breadcrumb'})
  const heading=crumb.getByRole('heading',{name:'Product launch film',level:1}), status=crumb.getByRole('status')
  const pin=crumb.getByText('Immutable revision',{exact:true}), parent=crumb.getByRole('link',{name:'Canvas'})
  await expect(heading).toBeVisible(); await expect(status).toHaveText('Saved v2'); await expect(pin).toBeVisible()
  measure({pinnedBreadcrumb:await inWidth(page,[parent,heading,status,pin])})
  await expect(button(page.getByRole('region',{name:'Canvas editor'}),'Edit latest')).toBeVisible(); await expect(button(page,'Save now')).toHaveCount(0)
  await expect(button(page,'Close editor')).toHaveCount(0)
  expect(apiRequests).toEqual([])
}