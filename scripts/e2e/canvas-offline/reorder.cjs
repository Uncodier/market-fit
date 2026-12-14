const assert = require('node:assert/strict')
const {expect} = require('@playwright/test')
const {origin,ids} = require('./requests.cjs')
const {button,box,save} = require('./browser.cjs')

module.exports = async function reorder({page,state,shot}) {
  await page.goto(`${origin}/canvas/${ids.id}`)
  const timeline = page.getByRole('region',{name:'Timeline'})
  const row = name => timeline.locator('[data-track-index]').filter({has:button(page,`Clip: ${name}`)})
  const order = () => timeline.locator('button[aria-label^="Clip: "]').evaluateAll(items=>items.map(item=>item.getAttribute('aria-label').slice(6)))
  const original = ['Timed caption','Headline','Accent','Background'], moved = ['Headline','Accent','Timed caption','Background']
  await expect.poll(order).toEqual(original)
  const originalSource = state.html, clock = page.getByLabel('Playhead (ms)')
  const caption = button(timeline,'Timed caption')
  await expect(caption).toHaveAttribute('aria-pressed','false')
  const start = await box(caption), end = await box(row('Accent'))
  await page.mouse.move(start.x+start.width/2,start.y+start.height/2); await page.mouse.down()
  try {
    await page.mouse.move(start.x+start.width/2,end.y+end.height*.8,{steps:8})
    await expect(row('Accent')).toHaveAttribute('data-insert','after')
    assert.deepEqual(await order(),original); await shot('reorder-between-tracks',timeline)
  } finally { await page.mouse.up() }
  await expect.poll(order).toEqual(moved); await expect(clock).toHaveValue('0')
  await expect(caption).toHaveAttribute('aria-pressed','true')
  await button(page,'Undo edit').click(); await expect.poll(order).toEqual(original)
  await expect(caption).toHaveAttribute('aria-pressed','true')
  await button(page,'Redo edit').click(); await expect.poll(order).toEqual(moved); await save(page,state)
  await expect(caption).toHaveAttribute('aria-pressed','true')
  const clipMarkup = html => html.match(/<p class="cv-layer cv-text" data-layer-id="cue"[^]*?<\/p>/)[0]
  assert.equal(clipMarkup(state.html),clipMarkup(originalSource))
  await page.reload(); await expect.poll(order).toEqual(moved)
}
