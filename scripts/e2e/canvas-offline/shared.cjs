const assert = require('node:assert/strict')
const {expect} = require('@playwright/test')
const {origin,title,ids} = require('./requests.cjs')
const {button,rendered,gesture,save,pose,theme,box,frame} = require('./browser.cjs')

module.exports = async function shared({page,state,shot,measure}) {
  await page.goto(`${origin}/embedded`)
  const region = page.getByRole('region',{name:'Canvas editor'}), timeline = page.getByRole('region',{name:'Timeline'})
  const picker = region.getByRole('radio',{name:'Headline',exact:true}), headline = button(timeline,'Headline')
  const inspect = button(timeline.getByRole('group',{name:'Actions for Headline'}),'Inspect layer')
  const original = rendered(page,title), compactText = 'Compact draft', finalText = 'Expanded draft'
  await original.click(); await expect(picker).toHaveAttribute('aria-checked','true')
  await button(page,'Move Headline').dblclick()
  const inline = frame(page).getByRole('textbox',{name:'Edit title on stage'})
  await inline.fill(compactText); await expect(timeline).toHaveCount(0)
  // Cross the boundary while the inline field is still dirty, before any save.
  assert.equal(state.writes.length,0); await button(page,'Edit mode').click()
  await expect(timeline).toBeVisible(); await expect(rendered(page,compactText)).toBeVisible()
  await expect(picker).toHaveCount(0); await expect(headline).toHaveAttribute('aria-pressed','true'); assert.equal(state.reads,1)
  // No explicit Save: the edit begun in compact must autosave once in full.
  await expect(region.getByText('Saved v2',{exact:true})).toBeVisible(); assert.equal(state.writes.length,1)
  await button(page,'Done').click(); await expect(timeline).toHaveCount(0)
  await expect(picker).toHaveAttribute('aria-checked','true')
  await expect(region.getByLabel('Title text',{exact:true})).toHaveValue(compactText)
  const a = await gesture(page,'Move Headline',[50,20],compactText,[80,80,480,92],[180,120,480,92]); await save(page,state)
  const b = await gesture(page,'Resize Headline se',[30,10],compactText,a.after,[180,120,540,112]); await save(page,state)
  await shot('compact-light',region)
  const version = state.version
  await button(page,'Edit mode').click(); await expect(timeline).toBeVisible(); await expect(headline).toHaveAttribute('aria-pressed','true')
  await inspect.click(); await expect(page.getByLabel('Title text',{exact:true})).toHaveValue(compactText)
  assert.equal(state.version,version); assert.equal(state.reads,1)
  // Undo after switching detail must reach the compact view's resize.
  await button(page,'Undo edit').click(); await expect.poll(() => pose(rendered(page,compactText))).toEqual(a.after)
  await button(page,'Redo edit').click(); await expect.poll(() => pose(rendered(page,compactText))).toEqual(b.after)
  const text = page.getByRole('textbox',{name:'Title text',exact:true}); await text.fill(finalText)
  await button(page,'Close inspector').click(); await button(page,'Done').click(); await expect(timeline).toHaveCount(0)
  await expect(rendered(page,finalText)).toBeVisible(); await expect(text).toHaveValue(finalText); await save(page,state)
  await button(page,'Edit mode').click(); await expect(headline).toHaveAttribute('aria-pressed','true'); await inspect.click(); await expect(text).toHaveValue(finalText)
  // At this height the real full viewer fits 750x262.5 at 100% of Fit.
  // One normal Zoom out (80% of Fit) gives 600x210 CSS px, i.e. 1:2.
  await page.setViewportSize({width:1680,height:575}); await button(page,'Zoom out').click()
  await expect.poll(async ()=>(await box(page.locator('iframe'))).width).toBe(600)
  const zoomLabel = await page.getByRole('region',{name:'Composition viewer'}).getByRole('button',{name:/Fit.*%/}).innerText()
  const c = await gesture(page,'Move Headline',[50,-10],finalText,b.after,[280,100,540,112]); await save(page,state)
  const d = await gesture(page,'Resize Headline se',[50,20],finalText,c.after,[280,100,640,152]); await save(page,state)
  await shot('full-half-scale',page.getByRole('region',{name:'Composition viewer'}))
  await page.setViewportSize({width:1440,height:900}); await theme(page,true)
  const writes = state.writes.length
  await button(page,'Close inspector').click(); await button(page,'Done').click(); await expect(timeline).toHaveCount(0); await expect(text).toHaveValue(finalText)
  await expect(picker).toHaveAttribute('aria-checked','true'); await expect(rendered(page,finalText)).toBeVisible(); assert.deepEqual(await pose(rendered(page,finalText)),d.after)
  await shot('compact-dark',region); assert.equal(state.reads,1); assert.equal(state.writes.length,writes)
  // Reopen in the canonical page surface; no host draft, fresh HTTP snapshot.
  await page.goto(`${origin}/canvas/${ids.id}`); await expect(rendered(page,finalText)).toBeVisible()
  assert.deepEqual(await pose(rendered(page,finalText)),d.after); assert.equal(state.reads,2); assert.equal(state.writes.length,writes)
  assert.equal(writes,6, 'One revision per text edit or completed gesture; none for presentation alone')
  measure({compactMove:a,compactResize:b,fullMove:c,fullResize:d,zoomLabel, version:state.version,writes,reads:state.reads, reopenedText: finalText})
}
