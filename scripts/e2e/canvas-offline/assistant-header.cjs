const {expect} = require('@playwright/test')
const {box, button} = require('./browser.cjs')

// boundingBox() uses main-frame coordinates even for a control inside the ordinary iframe.
const middleY = b => b.y + b.height / 2
const right = b => b.x + b.width
const near = (actual, target, label) => expect(Math.abs(actual - target), label).toBeLessThanOrEqual(1)

async function expectAssistantHeader(page) {
  const pane = page.getByLabel('Robots assistant', {exact:true})
  const toggle = pane.getByRole('button', {name:/^(Using selection:|Selection omitted$)/}), close = button(pane, 'Close assistant')
  const frame = pane.locator('iframe[title="Robots conversation"]')
  const plus = button(frame.contentFrame(), 'New instance')
  // Check resting paint, not the transient hover/focus feedback. Test actual hit targets
  // too: an invisible overlay can intercept a click even when all rectangles look right.
  await close.click({trial:true}); await plus.click({trial:true})
  await page.mouse.move(0, 0)
  for (const target of [close, toggle, plus]) {
    await expect(target).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(target).toHaveCSS('border-bottom-width', '0px')
  }
  const [rail, x, selection, add] = await Promise.all([pane, close, toggle, plus].map(box))
  for (const [label, rect] of [['Close', x], ['Canvas selection', selection], ['New instance', add]]) {
    near(middleY(rect), rail.y + 32, `${label} is centered in the same 64px header`)
  }
  near(x.x - rail.x, 4, 'Close is at the left pane edge')
  near(right(rail) - right(add), 4, 'New instance is at the right pane edge')
  expect(right(x)).toBeLessThanOrEqual(selection.x)
  expect(right(selection)).toBeLessThanOrEqual(add.x)

  return {mode:'ordinary Robots', viewport:page.viewportSize(), pane:rail, close:x, toggle:selection, newInstance:add}
}

module.exports = {expectAssistantHeader}