const assert = require('node:assert/strict')
const {expect} = require('@playwright/test')
const {origin, robotsFramePath, ids} = require('./requests.cjs')
const button = (page, name) => page.getByRole('button', {name, exact: true})
const frame = page => page.frameLocator('iframe[title^="Canvas "]')
const rendered = (page, text) => frame(page).getByText(text, {exact: true})
const status = page => {
  const host = new URL(page.url()).pathname === '/embedded' ? page.getByRole('region', {name: 'Canvas editor'}) : page.getByRole('banner')
  return host.getByRole('status').filter({hasText: /^Saved v\d+$/})
}

async function expectOrdinaryRobots(page) {
  const pane = page.locator('[aria-label="Robots assistant"]')
  const embed = pane.locator('iframe[title="Robots conversation"]')
  await expect(embed).toBeVisible()
  await expect(embed).toBeInViewport()
  await expect(embed).toHaveAttribute('src', robotsFramePath)
  await expect(embed).toHaveAttribute('referrerpolicy', 'no-referrer')
  await expect(embed).toHaveAttribute('data-robots-help', 'true')
  await expect(embed).toHaveAttribute('data-robots-session', /^[a-f0-9-]{36}$/)
  await expect(embed).toHaveAttribute('data-robots-actor', ids.actor)
  await expect(embed).toHaveAttribute('data-robots-site', ids.site)
  // A matching src alone is not a loaded frame (e.g. srcdoc or a blocked navigation).
  const navigation = () => embed.contentFrame().locator('html').evaluate(el => ({
    url: el.ownerDocument.URL, referrer: el.ownerDocument.referrer,
  }))
  await expect.poll(navigation).toEqual({url:origin + robotsFramePath, referrer:''})
  expect((await box(embed)).y, 'Ordinary iframe starts at the pane top, not below a toolbar').toBe((await box(pane)).y)
  await expect(button(pane, 'Robots')).toHaveCount(0)
  await expect(button(pane, 'New instance')).toHaveCount(0) // The ordinary + belongs to the iframe.
  await expect(page.getByRole('log', {name:'Private Robots conversation'})).toBeHidden()
  return navigation()
}

async function theme(page, dark) {
  await page.emulateMedia({colorScheme: dark ? 'dark' : 'light'})
  await page.evaluate(dark => document.documentElement.classList.toggle('dark', dark), dark)
  const colors = await page.evaluate(() => {
    const s = getComputedStyle(document.body)
    return {bg: s.backgroundColor, fg: s.color}
  })
  assert.notEqual(colors.bg, colors.fg); assert.notEqual(colors.bg, 'rgba(0, 0, 0, 0)')
  return colors
}
async function inWidth(page, locators) {
  const width = await page.evaluate(() => document.documentElement.clientWidth)
  const scroll = await page.evaluate(() => document.documentElement.scrollWidth)
  assert.ok(scroll <= width + 1, `Document overflow: ${scroll} > ${width}`)
  for (const loc of locators) {
    const b = await box(loc); assert.ok(b.x >= -1 && b.x+b.width <= width+1, `Clipped control: ${JSON.stringify(b)} at ${width}`)
  }
  return {width, scroll}
}
async function box(loc) {
  const b = await loc.boundingBox()
  assert.ok(b && b.width > 0 && b.height > 0, `Expected visible geometry for ${loc}: ${JSON.stringify(b)}`)
  return b
}
async function pose(loc) {
  return loc.evaluate(el => {
    const m = new DOMMatrixReadOnly(getComputedStyle(el).transform)
    return [m.e,m.f,el.offsetWidth,el.offsetHeight]
  })
}
async function gesture(page, name, delta, text, before, after) {
  const target = button(page, name), layer = rendered(page, text)
  await target.scrollIntoViewIfNeeded()
  const stage = await box(page.locator('iframe')), handle = await box(target)
  assert.equal(stage.width, 600, `${name}: expected a measured 50% stage`); assert.equal(stage.height, 210)
  assert.deepEqual(await pose(layer), before)
  const x = Math.round(handle.x + handle.width/2), y = Math.round(handle.y + handle.height/2)
  await page.mouse.move(x,y); await page.mouse.down()
  try {
    await page.mouse.move(x+delta[0],y+delta[1], {steps: 6})
    // Check the real layer inside the frame during capture, not just the outer selection border.
    await expect.poll(() => pose(layer), {message: `${name}: live frame geometry`}).toEqual(after)
  } finally { await page.mouse.up() }
  await expect.poll(() => pose(layer)).toEqual(after)
  const values = await Promise.all(['X (px)','Y (px)','Width (px)','Height (px)'].map(label => page.getByLabel(label, {exact:true}).inputValue()))
  assert.deepEqual(values.map(Number), after)
  return {board: [stage.width,stage.height], screenDelta: delta, before, after: values.map(Number)}
}
async function save(page, state) {
  await button(page, 'Save now').click()
  await expect(status(page)).toBeVisible(); await expect(status(page)).toHaveText(`Saved v${state.version}`)
  await expect(page.getByRole('alert')).toHaveCount(0)
}
module.exports = {button, frame, rendered, status, expectOrdinaryRobots, theme, inWidth, box, pose, gesture, save}
