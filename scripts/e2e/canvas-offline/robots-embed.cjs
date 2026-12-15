const {expect} = require('@playwright/test')
const {origin, ids, robotsFramePath} = require('./requests.cjs')
const {button, expectOrdinaryRobots} = require('./browser.cjs')

module.exports = async function robotsEmbed({page, state, measure}) {
  state.robotsFrameFixture = 'empty' // No state.assistant: the workspace RPC reports the private feature off.
  const url = `${origin}/canvas/${ids.id}`
  await page.goto(url)
  const headline = button(page.getByRole('region', {name:'Timeline'}), 'Headline')
  await headline.click()
  await expect(headline).toHaveAttribute('aria-pressed', 'true')

  // Opening is explicit when private Canvas is off: keep the full editor width until then.
  const pane = page.getByRole('complementary', {name:'Robots assistant'})
  await expect(pane).toBeHidden()
  const topbar = page.getByRole('banner'), help = button(topbar, 'Help')
  await expect(button(topbar, 'Assistant')).toHaveCount(0)
  const frameLoad = Promise.withResolvers()
  await page.route(origin + robotsFramePath, async route => { await frameLoad.promise; await route.fallback() })
  const loading = pane.getByRole('status', {name:'Loading messages'})
  try {
    await help.click()
    await expect(loading).toBeInViewport()
    await expect(loading).toHaveText('')
  } finally { frameLoad.resolve() }
  const frame = await expectOrdinaryRobots(page)
  await expect(loading).toHaveCount(0)
  await expect(pane.getByRole('group', {name:'Assistant mode', exact:true, includeHidden:true})).toHaveCount(0)
  await expect(pane.getByRole('button', {name:'Canvas selection', exact:true, includeHidden:true})).toHaveCount(0)
  await button(pane, 'Close assistant').click()
  await expect(pane).toBeHidden()
  await expect(help).toBeFocused()
  await expect(headline).toHaveAttribute('aria-pressed', 'true')
  await expect(page).toHaveURL(url)
  expect(state.writes).toEqual([])
  measure({frame})
}