const {expect} = require('@playwright/test')
const {origin} = require('./requests.cjs')
const {box, button, frame, pose, rendered} = require('./browser.cjs')

module.exports = async function demoStage({page, measure}) {
  const requests = []
  page.on('request', r => { if (/^\/(api|rest)\//.test(new URL(r.url()).pathname)) requests.push(r.url()) })
  await page.setViewportSize({width:1728,height:1000})
  await page.goto(`${origin}/canvas/ca000003-0000-4000-8000-000000000001`)
  await expect(page.getByRole('heading',{name:'Open studio week',level:1})).toBeVisible()
  const headline = rendered(page,'Open studio week'), board = frame(page).owner()
  const timeline = page.getByRole('region',{name:'Timeline'}), headTrack = button(timeline,'Headline')
  // Custom SVG children still select by source range. The built-in Circle is a single editable shape.
  await page.getByRole('tab',{name:'Insert'}).click()
  await button(page,'Custom HTML or SVG').click()
  const dialog = page.getByRole('dialog',{name:'Insert custom HTML or SVG'})
  await dialog.getByLabel('Fragment type').selectOption('svg')
  await dialog.getByLabel('Fragment name').fill('Custom circle')
  await dialog.getByLabel('Fragment markup').fill('<svg width="100%" height="100%" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#f7b767"/></svg>')
  await button(dialog,'Insert fragment').click()
  const circle = frame(page).locator('circle[r="40"]').filter({visible:true}).last()
  const outline = frame(page).locator('#cv-nested-selection')
  await expect(button(page,'Move Custom circle')).toBeVisible()
  const disc = await box(circle)
  await page.mouse.click(disc.x+disc.width/2,disc.y+disc.height/2)
  await expect(outline).toBeVisible()
  await expect(button(timeline,'Custom circle')).toHaveAttribute('aria-pressed','true')
  await expect(button(page,'Move Custom circle')).toHaveCount(0)
  async function expectAligned() {
    await expect.poll(()=>circle.evaluate(el=>{
      const rect = el.getBoundingClientRect(), mark = document.querySelector('#cv-nested-selection')
      const bounds = mark.getBoundingClientRect()
      return Math.max(...['left','top','width','height'].map(key=>Math.abs(rect[key]-bounds[key])))
    })).toBeLessThan(1)
  }
  await expectAligned()
  await expect(outline).toHaveCSS('pointer-events','none')
  await button(page,'Zoom in').click()
  await expectAligned()
  await page.getByRole('tab',{name:'Preview'}).click()
  await expect(outline).toHaveCount(0)
  await page.getByRole('tab',{name:'Design'}).click()
  await expect(outline).toBeVisible()
  await expectAligned()
  await button(page,'Select parent layer').click()
  await expect(outline).toBeHidden()
  await expect(button(page,'Resize Custom circle se')).toBeVisible()
  await button(page,'Undo edit').click()
  await expect(button(timeline,'Custom circle')).toHaveCount(0)
  await page.getByTitle('Fit stage to viewer').click()
  await page.getByRole('tab',{name:'Assets'}).click()

  await expect(headline).toBeVisible(); await headTrack.click()
  const stage = await box(board), scale = stage.width/1920, before = await pose(headline), title = await box(headline)
  expect(scale).toBeGreaterThan(.35); expect(scale).toBeLessThan(.5)
  // Pull the title partly offstage, then grab the visible part again, away from its handles.
  const move = async (x,y,dx,dy) => {
    const [left,top,w,h] = await pose(headline)
    const expected = [expect.closeTo(left+dx/scale,1),expect.closeTo(top+dy/scale,1),w,h]
    await page.mouse.move(x,y); await page.mouse.down()
    try {
      await page.mouse.move(x+dx,y+dy,{steps:6}); await expect.poll(()=>pose(headline)).toEqual(expected)
    } finally {await page.mouse.up()}
    await expect.poll(()=>pose(headline)).toEqual(expected); await expect(headTrack).toHaveAttribute('aria-pressed','true')
  }
  const dx = -Math.ceil(before[0]*scale)-20
  await move(Math.round(title.x+title.width/2),Math.round(title.y+title.height/2),dx,36)
  const clipped = await box(headline); expect(clipped.x).toBeLessThan(stage.x)
  await move(Math.round(stage.x+36),Math.round(clipped.y+clipped.height/3),48,-12)
  const after = await pose(headline)

  // Drag a bundled SVG from the demo shelf. Its own new track must be the only insert.
  const art = button(page.getByRole('region',{name:'Asset library'}),'Studio spark'), tile = await box(art)
  const x = Math.round(stage.x+stage.width*.7), y = Math.round(stage.y+stage.height*.25)
  await page.mouse.move(tile.x+tile.width/2,tile.y+tile.height/2); await page.mouse.down()
  try {
    await page.mouse.move(tile.x+tile.width/2+15,tile.y+tile.height/2,{steps:4})
    await expect(page.getByRole('region',{name:'Drop on composition'})).toBeVisible()
    await page.mouse.move(x,y,{steps:12}); await page.mouse.move(x+1,y); await page.mouse.move(x,y)
  } finally {await page.mouse.up()}
  await expect(button(timeline,'Studio spark')).toHaveAttribute('aria-pressed','true')
  await button(page,'Undo edit').click(); await expect(button(timeline,'Studio spark')).toHaveCount(0)
  await expect.poll(()=>pose(headline)).toEqual(after)
  await button(page,'Save now').click(); await expect(page.getByRole('banner').getByRole('status')).toHaveText(/^Saved v\d+$/)
  await page.reload(); await expect.poll(()=>pose(headline)).toEqual(after)
  expect(requests).toEqual([]); measure({scale,before,after,liveRequests:requests.length})
}