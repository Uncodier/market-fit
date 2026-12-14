const assert = require('node:assert/strict')
const {expect} = require('@playwright/test')
const {origin, ids, title, width, height} = require('./requests.cjs')
const {box, button, frame, pose, rendered, save} = require('./browser.cjs')

const composition = `<!doctype html><html lang="en"><head><title>${title}</title></head><body>
<main class="cv-stage" data-cv-runtime="1" data-width="${width}" data-height="${height}" data-duration-ms="4000" data-fps="25">
  <h1 class="cv-layer cv-text" data-layer-id="headline" data-name="Headline" style="--x:-140px;--y:60px;--w:540px;--h:150px;background:#d5ece8;text-align:right;font-size:42px">${title}</h1>
  <h2 class="cv-layer cv-text" data-layer-id="cover" data-name="Cover" style="--x:120px;--y:100px;--w:200px;--h:90px;background:#7393b3;text-align:right"><em style="font-family:monospace;font-size:32px;line-height:1.25;letter-spacing:2px;color:#621337">Cover</em></h2>
  <figure class="cv-layer cv-box" data-layer-id="rule" data-name="Rule" style="--x:180px;--y:278px;--w:300px;--h:4px;background:#1b4140"></figure>
  <article class="cv-layer cv-svg" data-layer-id="badge" data-name="Badge" style="--x:20px;--y:85px;--w:80px;--h:80px"><svg width="80" height="80" viewBox="0 0 80 80"><circle data-element-id="disc" cx="40" cy="40" r="32" fill="#b5533c"/></svg></article>
  <p class="cv-layer cv-text" data-layer-id="orbit" data-name="Orbit" data-keys='[{"t":800,"x":760},{"t":1600,"y":190}]' style="--x:630px;--y:90px;--w:220px;--h:90px;--rotate:24deg;background:#ecd5a4">Orbit</p>
</main></body></html>`

async function center(layer) {
  const b = await box(layer)
  return {x:Math.round(b.x+b.width/2), y:Math.round(b.y+b.height/2)}
}

async function drag(page, {x,y}, [dx,dy], live) {
  await page.mouse.move(x,y); await page.mouse.down()
  try {
    await page.mouse.move(x+dx,y+dy,{steps:8})
    await live()
  } finally { await page.mouse.up() }
}

module.exports = async function stageDrag({page, state, measure}) {
  state.html = composition
  await page.goto(`${origin}/canvas/${ids.id}`)
  const timeline = page.getByRole('region',{name:'Timeline'})
  const board = frame(page).owner(), undo = button(page,'Undo edit')
  const layers = {Headline:rendered(page,title), Cover:frame(page).getByRole('heading',{level:2}), Rule:frame(page).getByRole('figure'),
    Badge:frame(page).getByRole('article'), Orbit:rendered(page,'Orbit')}
  const poses = async () => Object.fromEntries(await Promise.all(Object.entries(layers).map(async ([name,l]) => [name,await pose(l)])))
  const track = name => button(timeline,name)
  async function select(name) {
    await track(name).click(); await expect(track(name)).toHaveAttribute('aria-pressed','true')
  }
  async function move(name, point, delta) {
    const before = await poses(), stage = await box(board), [x,y,...size] = before[name]
    const expected = {...before, [name]:[expect.closeTo(x+delta[0]*width/stage.width,0), expect.closeTo(y+delta[1]*height/stage.height,0), ...size]}
    await drag(page,point,delta,() => expect.poll(poses,{message:`${name}: only the selected layer translates in the frame during drag`}).toEqual(expected))
    await expect.poll(poses,{message:`${name}: committed frame geometry`}).toEqual(expected)
    await expect(track(name)).toHaveAttribute('aria-pressed','true')
    measure({name, point, screenDelta:delta, scale:stage.width/width, before:before[name], after:(await poses())[name]})
    return before
  }
  async function undoMove(before) {
    await undo.click(); await expect.poll(poses).toEqual(before); await expect(undo).toBeDisabled()
  }
  async function noMove(label, hit) {
    await save(page,state); await expect(hit).toBeVisible()
    const before = await poses(), point = await center(hit), writes = state.writes.length
    const unchanged = () => expect.poll(poses,{message:`${label}: stage geometry must not change`}).toEqual(before)
    await drag(page,point,[40,16],unchanged); await unchanged()
    await save(page,state); assert.equal(state.writes.length,writes,`${label}: drag must not create an edit`)
    measure({guard:label, point, additionalWrites:state.writes.length-writes})
  }

  await expect(layers.Headline).toBeVisible(); await select('Headline'); await expect(undo).toBeDisabled()
  // Zoom via the viewer, then measure the actual frame (not the Fit percentage).
  while ((await box(board)).width > width*.45) {
    const previous = (await box(board)).width
    await button(page,'Zoom out').click(); await expect.poll(async () => (await box(board)).width).toBeLessThan(previous)
  }
  const stage = await box(board), headline = await box(layers.Headline), overlap = await center(layers.Cover)
  assert.ok(stage.width/width >= .35 && stage.width/width <= .45, 'Expected a stage near 40% scale')
  await expect(board).toBeInViewport({ratio:.99})
  assert.ok(headline.x < stage.x && stage.x < overlap.x && overlap.x < headline.x+headline.width &&
    headline.y < overlap.y && overlap.y < headline.y+headline.height, 'Cover center must overlap the visible, clipped headline interior')
  measure({stage, headline, overlap, initial:await poses()})
  const before = await move('Headline',overlap,[40,16])
  await undoMove(before)

  await expect(track('Headline')).toHaveAttribute('aria-pressed','true')
  await page.mouse.click(overlap.x,overlap.y)
  await expect(track('Cover')).toHaveAttribute('aria-pressed','true'); await expect(track('Headline')).toHaveAttribute('aria-pressed','false')
  await select('Headline')
  const disc = await center(layers.Badge.locator('circle'))
  assert.ok(disc.x > headline.x && disc.x < headline.x+headline.width && disc.y > headline.y && disc.y < headline.y+headline.height,
    'The SVG child must be under the selected headline’s drag surface')
  await page.mouse.click(disc.x,disc.y)
  await expect(track('Badge')).toHaveAttribute('aria-pressed','true'); await expect(button(page,'Select parent layer')).toBeVisible()
  const outline = frame(page).locator('#cv-nested-selection')
  await expect(outline).toBeVisible()
  await expect(button(page,'Move Badge')).toHaveCount(0)
  const typography = el => {
    const s = getComputedStyle(el)
    return [el.tagName,s.fontFamily,s.fontSize,s.fontStyle,s.fontWeight,s.lineHeight,s.letterSpacing,s.color,s.textAlign]
  }
  const coverText = layers.Cover.locator('em'), coverStyle = await coverText.evaluate(typography)
  await select('Headline'); await expect(outline).toBeHidden(); await page.mouse.dblclick(overlap.x,overlap.y)
  const inline = frame(page).getByRole('textbox',{name:'Edit title on stage'})
  await expect(inline).toBeFocused(); await expect(inline).toHaveText('Cover')
  const editorStyle = await inline.evaluate(typography)
  assert.deepEqual(editorStyle,coverStyle,'The projected paragraph text keeps its existing styles while editing')
  await inline.fill('Cancel me'); await inline.press('Escape'); await expect(coverText).toHaveText('Cover')
  await expect(undo).toBeDisabled()
  await page.mouse.dblclick(overlap.x,overlap.y)
  await inline.fill('New <cover>'); await inline.press('Enter')
  await expect(coverText).toHaveText('New <cover>'); await expect(inline).toHaveCount(0)
  assert.deepEqual(await coverText.evaluate(typography),coverStyle)
  await undo.click(); await expect(coverText).toHaveText('Cover'); await expect(undo).toBeDisabled()
  measure({inlineTextStyle:editorStyle})

  await select('Rule'); assert.ok((await box(layers.Rule)).height < 2, 'Rule is less than two screen pixels thick')
  await undoMove(await move('Rule',await center(layers.Rule),[-20,12]))
  const ruleActions = timeline.getByRole('group',{name:'Actions for Rule'})
  await button(ruleActions,'Lock').click(); await expect(button(ruleActions,'Unlock')).toBeVisible()
  await noMove('Locked rule',layers.Rule)
  await undo.click(); await expect(button(ruleActions,'Lock')).toBeVisible(); await expect(undo).toBeDisabled()
  await select('Headline'); await page.getByRole('tab',{name:'Preview'}).click()
  await expect(board).toHaveAttribute('title',/^Canvas isolated preview/)
  await noMove('Preview',layers.Cover)
  await expect(track('Headline')).toHaveAttribute('aria-pressed','true'); await expect(undo).toBeDisabled()

  await page.getByRole('tab',{name:'Design'}).click(); await select('Orbit')
  const slider = timeline.getByRole('slider',{name:'Playhead (ms)'}), ruler = await box(slider)
  await slider.click({position:{x:Math.round(ruler.width*.6),y:ruler.height/2}})
  const keyedTime = Number(await slider.inputValue())
  assert.ok(keyedTime >= 1600 && keyedTime < 4000, 'Seek beyond both position keys while Orbit is visible')
  await expect.poll(() => pose(layers.Orbit)).toEqual([760,190,220,90])
  await move('Orbit',await center(layers.Orbit),[-32,12])
  const [keyX,keyY] = await pose(layers.Orbit)
  const angle = await layers.Orbit.evaluate(el => {
    const m = new DOMMatrixReadOnly(getComputedStyle(el).transform)
    return Math.atan2(m.b,m.a)*180/Math.PI
  })
  expect(angle).toBeCloseTo(24,2)
  await slider.click({position:{x:Math.round(ruler.width*.5),y:ruler.height/2}})
  const mid = Number(await slider.inputValue())
  assert.ok(mid > 1600 && mid < keyedTime)
  await expect.poll(() => pose(layers.Orbit)).toEqual([
    expect.closeTo(760+(keyX-760)*(mid-800)/(keyedTime-800),1),
    expect.closeTo(190+(keyY-190)*(mid-1600)/(keyedTime-1600),1),220,90])
  await slider.press('Home'); await expect(slider).toHaveValue('0')
  await expect.poll(() => pose(layers.Orbit)).toEqual([630,90,220,90])
  measure({keyedTime, keyedPosition:[keyX,keyY], rotation:angle, basePose:await pose(layers.Orbit)})

  // The new playhead key leaves the base and the two authored keys untouched.
  await page.getByRole('tab',{name:'Source'}).click()
  const source = page.getByRole('textbox',{name:'HTML source'})
  const keys = await source.evaluate(el => JSON.parse(new DOMParser().parseFromString(el.value,'text/html')
    .querySelector('[data-layer-id="orbit"]').getAttribute('data-keys')))
  expect(keys).toEqual([{t:800,x:760},{t:1600,y:190},{t:keyedTime,x:expect.closeTo(keyX,1),y:expect.closeTo(keyY,1)}])
  measure({keys})
  await undo.click(); await expect(source).toHaveValue(composition); await expect(undo).toBeDisabled()
}