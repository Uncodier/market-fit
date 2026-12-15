const assert = require('node:assert/strict')
const {expect} = require('@playwright/test')
const {origin, ids, title} = require('./requests.cjs')
const {button, frame, rendered} = require('./browser.cjs')

module.exports = async function playbackShortcut({page, state}) {
  await page.goto(`${origin}/canvas/${ids.id}`)
  const play = button(page,'Play'), pause = button(page,'Pause'), slider = page.getByLabel('Playhead (ms)')
  const list = page.getByRole('region',{name:'Track list'})
  await expect(rendered(page,title)).toBeVisible()
  // No initial click required; holding the key must not toggle twice.
  await page.keyboard.down('Space'); await page.keyboard.down('Space'); await page.keyboard.up('Space')
  await expect(pause).toBeVisible()
  await list.press('Space'); await expect(play).toBeVisible()

  await slider.fill('1000'); await slider.press('Space')
  await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(1050)
  await pause.click()
  const clip = button(list,'Clip: Headline')
  await clip.click(); await clip.press('Space'); await expect(pause).toBeVisible()
  await clip.press('Space'); await expect(play).toBeVisible()

  // The focused opaque frame handles playback, but never captures a typed space.
  await page.getByRole('tab',{name:'Preview'}).click()
  await rendered(page,title).click()
  await page.keyboard.press('Space'); await expect(pause).toBeVisible()
  await page.keyboard.press('Space'); await expect(play).toBeVisible()
  await page.getByRole('tab',{name:'Design'}).click()
  await button(page,'Move Headline').dblclick()
  const field = frame(page).getByRole('textbox',{name:'Edit title on stage'})
  await field.press('End')
  await field.press('Space'); await page.keyboard.type('notes')
  await expect(field).toHaveText(`${title} notes`); await expect(play).toBeVisible()
  await field.press('Escape')
  assert.equal(state.writes.length,0)
}