const {expect} = require('@playwright/test')
const {box, button} = require('./browser.cjs')

// boundingBox() uses main-frame coordinates even for a control inside the ordinary iframe.
const middleY = b => b.y + b.height / 2
const right = b => b.x + b.width
const near = (actual, target, label) => expect(Math.abs(actual - target), label).toBeLessThanOrEqual(1)

async function expectAssistantHeader(page, privateMode) {
  const pane = page.getByLabel('Robots assistant', {exact:true})
  const group = pane.getByRole('group', {name:'Assistant mode', exact:true})
  const toggle = button(group, 'Canvas selection'), close = button(pane, 'Close assistant')
  const frame = pane.locator('iframe[title="Robots conversation"]')
  const plus = button(privateMode ? pane : frame.contentFrame(), 'New instance')
  const log = pane.getByRole('log', {name:'Private Robots conversation'})

  await expect(group.getByRole('button')).toHaveCount(1)
  await expect(toggle).toHaveAttribute('aria-pressed', String(privateMode))
  await expect(group).toHaveCSS('position', 'absolute')
  await expect(group).toHaveCSS('pointer-events', 'none')
  await expect(toggle).toHaveCSS('pointer-events', 'auto')
  // Check resting paint, not the transient hover/focus feedback. Test actual hit targets
  // too: an invisible overlay can intercept a click even when all rectangles look right.
  await close.click({trial:true}); await plus.click({trial:true})
  await page.mouse.move(0, 0)
  for (const target of [group, close, toggle, plus]) {
    await expect(target).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(target).toHaveCSS('border-bottom-width', '0px')
  }
  await expect(group).toHaveCSS('background-image', 'none')

  const [rail, overlay, x, selection, add] = await Promise.all([pane, group, close, toggle, plus].map(box))
  expect(overlay.y).toBe(rail.y)
  expect(overlay.height).toBe(64)
  for (const [label, rect] of [['Close', x], ['Canvas selection', selection], ['New instance', add]]) {
    near(middleY(rect), rail.y + 32, `${label} is centered in the same 64px header`)
  }
  near(x.x - rail.x, 4, 'Close is at the left pane edge')
  near(right(rail) - right(add), 4, 'New instance is at the right pane edge')
  expect(right(x)).toBeLessThanOrEqual(selection.x)
  expect(right(selection)).toBeLessThanOrEqual(add.x)

  let scrollInset
  if (privateMode) {
    expect(await plus.evaluate(el => el.offsetParent.getBoundingClientRect().top), 'Private wrapper starts at the pane top').toBe(rail.y)
    scrollInset = (await box(log)).y - rail.y
    expect(scrollInset, 'Private history starts below the shared header').toBe(64)
  }
  return {mode:privateMode ? 'private' : 'ordinary (control fixture)', viewport:page.viewportSize(),
    pane:rail, close:x, toggle:selection, newInstance:add, scrollInset}
}

module.exports = {expectAssistantHeader}