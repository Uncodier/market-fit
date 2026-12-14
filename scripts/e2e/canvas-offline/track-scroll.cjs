const assert = require('node:assert/strict')
const {expect} = require('@playwright/test')
const {origin, ids, title} = require('./requests.cjs')
const {box, button, rendered} = require('./browser.cjs')

const minRowHeight = 40 // CSS pixels, including when the track list overflows.
const url = `${origin}/canvas/${ids.id}`
const frames = (page, n) => page.evaluate(n => new Promise(resolve => {
  function next() { if (--n === 0) resolve(); else requestAnimationFrame(next) }
  requestAnimationFrame(next)
}), n)

function controls(page) {
  const timeline = page.getByRole('region', {name:'Timeline', exact:true})
  const list = timeline.getByRole('region', {name:'Track list', exact:true})
  return {
    list, rows:list.locator('[data-track-index]'),
    fixed:{
      editor: page.getByRole('region', {name:'Canvas editor', exact:true}),
      stage: page.getByRole('region', {name:'Composition viewer', exact:true}),
      frame: page.locator('iframe[title="Canvas design stage"]'),
      heading: timeline.getByRole('button', {name:/^Timeline · \d+ tracks$/}),
      ruler: timeline.getByRole('slider', {name:'Playhead (ms)'}),
    },
  }
}

// Sample on animation frames throughout browser wheel delivery. Checking only the
// final boxes would miss a viewer that jumps during scrolling and then snaps back.
async function watchGeometry(page, list, fixed) {
  const names = Object.keys(fixed)
  const elements = await Promise.all(Object.values(fixed).map(loc => loc.elementHandle()))
  return page.evaluateHandle(({list, names, elements}) => {
    const rect = el => {
      const {x,y,width,height} = el.getBoundingClientRect()
      return {x,y,width,height}
    }
    const initial = elements.map(rect), maxDrift = Object.fromEntries(names.map(name => [name,0]))
    const ancestors = []
    for (let el=list.parentElement; el; el=el.parentElement) ancestors.push([el,el.scrollTop])
    let maxOuterScroll = 0, samples = 0, at = 0
    function sample() {
      samples++
      elements.forEach((el, i) => {
        const current = rect(el), name = names[i]
        maxDrift[name] = Math.max(maxDrift[name], ...Object.keys(current).map(k => Math.abs(current[k]-initial[i][k])))
      })
      for (const [el,top] of ancestors) maxOuterScroll = Math.max(maxOuterScroll, Math.abs(el.scrollTop-top))
      at = requestAnimationFrame(sample)
    }
    sample()
    return () => {
      cancelAnimationFrame(at)
      return {samples, initial:Object.fromEntries(names.map((name,i) => [name,initial[i]])), maxDrift, maxOuterScroll}
    }
  }, {list:await list.elementHandle(), names, elements})
}

function assertStable({maxDrift, maxOuterScroll}) {
  for (const [name,drift] of Object.entries(maxDrift)) assert.ok(drift <= 1, `${name} moved or resized by ${drift}px during wheel input`)
  assert.equal(maxOuterScroll, 0, 'Wheel input escaped the track list')
}

async function loaded(page, count) {
  const c = controls(page)
  await expect(rendered(page,title)).toBeVisible()
  await expect(c.fixed.heading).toHaveAccessibleName(`Timeline · ${count} tracks`)
  await expect(c.rows).toHaveCount(count)
  await frames(page, 3) // Allow the initial stage ResizeObserver to fit the board.
  const sizes = await c.list.evaluate(el => ({
    count:el.querySelectorAll('[data-track-index]').length, height:el.clientHeight, content:el.scrollHeight,
    minRow:Math.min(...Array.from(el.querySelectorAll('[data-track-index]'), row => row.getBoundingClientRect().height)),
  }))
  assert.ok(sizes.minRow >= minRowHeight, `${count} tracks: shortest row is only ${sizes.minRow}px`)
  if (page.context().browser().browserType().name() === 'webkit') {
    await expect(page.locator('html')).toHaveClass(/\bsafari\b/)
  }
  for (const loc of [...Object.values(c.fixed),c.list]) await expect(loc).toBeInViewport()
  return {...c, sizes}
}

async function wheelAtList(page, list, delta) {
  const b = await box(list)
  await page.mouse.move(b.x+b.width/2, b.y+b.height/2)
  await page.mouse.wheel(0, delta)
}

module.exports = async function trackScroll({page, state, measure, shot}) {
  await page.goto(url)
  const few = await loaded(page, 4)
  assert.equal(few.sizes.content, few.sizes.height, 'Four tracks should fit without vertical overflow')
  await expect(few.rows.last()).toBeInViewport({ratio:.99})
  const watch = await watchGeometry(page, few.list, few.fixed)
  await wheelAtList(page, few.list, 180); await frames(page, 6)
  assert.equal(await few.list.evaluate(el => el.scrollTop), 0)
  const fewGeometry = await watch.evaluate(stop => stop()); await watch.dispose()
  measure({few:few.sizes,...fewGeometry}); assertStable(fewGeometry)

  // Only this case's in-memory HTTP document changes. Reopen the real editor
  // rather than appending test nodes to the timeline DOM or calling its handlers.
  const swatches = Array.from({length:28}, (_,i) => `<div class="cv-layer cv-box" data-layer-id="swatch-${i}" data-name="Swatch ${i}" style="--x:20px;--y:20px;--w:24px;--h:24px;background:#99d5c9"></div>`)
  state.html = state.html.replace('</main>', swatches.join('\n')+'\n</main>')
  await page.reload()
  const {list, rows, fixed, sizes} = await loaded(page, 32)
  const max = sizes.content - sizes.height
  assert.ok(max > sizes.height, 'Dense fixture must have more than a full viewport of hidden tracks')
  const scrollTop = () => list.evaluate(el => el.scrollTop)
  assert.equal(await scrollTop(), 0)
  const viewport = await box(list), before = await box(rows.last())
  assert.ok(before.y >= viewport.y+viewport.height, 'Last row must start offscreen')
  const gutterLeft = Math.ceil(before.x + before.width)
  const gutter = {x:gutterLeft, y:Math.ceil(viewport.y), width:Math.floor(viewport.x+viewport.width)-gutterLeft, height:Math.floor(viewport.height)-1}
  assert.ok(gutter.width > 0, 'The desktop scrollbar must keep a stable gutter')
  // Sample the painted gutter: computed pseudo-element styles can include an inactive :hover rule in Chromium.
  const captureGutter = () => page.screenshot({clip:gutter})
  const idleGutter = await captureGutter()

  // Leave room for the page to scroll, so the bottom-edge test can actually
  // detect scroll chaining. This changes no editor or timeline styles.
  await page.evaluate(() => {
    const tail = document.createElement('div'); tail.style.height = '256px'; tail.setAttribute('aria-hidden','true')
    document.body.append(tail)
  })
  await frames(page, 3)
  assert.ok(await page.evaluate(() => document.scrollingElement.scrollHeight - innerHeight >= 250))
  const denseWatch = await watchGeometry(page, list, fixed)
  await wheelAtList(page, list, 160)
  await expect.poll(scrollTop).toBeGreaterThan(0)
  await expect.poll(async () => (await captureGutter()).equals(idleGutter)).toBe(false)
  // A stationary pointer over the clips must not keep the scrollbar visible.
  await expect.poll(async () => (await captureGutter()).equals(idleGutter)).toBe(true)
  const partial = await scrollTop(); assert.ok(partial < max, 'First wheel step should not skip to the end')
  await wheelAtList(page, list, -160); await expect.poll(scrollTop).toBe(0)
  await wheelAtList(page, list, sizes.content); await expect.poll(scrollTop).toBeGreaterThanOrEqual(max-1)
  await wheelAtList(page, list, 220); await frames(page, 8)
  const denseGeometry = await denseWatch.evaluate(stop => stop()); await denseWatch.dispose()
  measure({many:sizes, partial, bottom:await scrollTop(), ...denseGeometry}); assertStable(denseGeometry)
  await expect(rows.last()).toBeInViewport({ratio:.99})
  const bottom = await box(rows.last())
  assert.ok(Math.abs(before.y-bottom.y-max) <= 1, 'Visible rows must travel with the internal scroll offset')
  const ruler = await box(fixed.ruler)
  const clip = await box(list.locator('[data-kind]').filter({has:button(page,'Clip: Background')}))
  measure({ruler, fullDurationClip:clip})
  assert.ok(Math.abs(ruler.x-clip.x)<=1 && Math.abs(ruler.x+ruler.width-clip.x-clip.width)<=1,
    `Full-duration Background clip [${clip.x},${clip.x+clip.width}] should align with ruler [${ruler.x},${ruler.x+ruler.width}]`)
  assert.equal(state.writes.length, 0, 'Wheel input must not edit or save')

  // The original four tracks are now at the bottom, beyond the first screenful.
  // Use measured pointer positions; locator.dragTo()/hover() could auto-scroll.
  const order = () => list.locator('button[aria-label^="Clip: "]').evaluateAll(items => items.map(el => el.getAttribute('aria-label').slice(6)))
  const original = await order()
  assert.deepEqual(original.slice(-4), ['Timed caption','Headline','Accent','Background'])
  const grip = button(list, 'Reorder Timed caption'), target = rows.filter({has:button(page,'Reorder Accent')})
  await expect(grip).toBeInViewport({ratio:.99}); await expect(target).toBeInViewport({ratio:.99})
  const a = await box(grip), b = await box(target), x = a.x+a.width/2
  await page.mouse.move(x,a.y+a.height/2); await page.mouse.down()
  try {
    await page.mouse.move(x,b.y+b.height*.75,{steps:8}); await expect(target).toHaveAttribute('data-insert','after')
  } finally { await page.mouse.up() }
  await expect.poll(order).toEqual([...original.slice(0,-4),'Headline','Accent','Timed caption','Background'])
  assert.ok(await scrollTop() > 0, 'Reorder should not jump back to the first tracks')
  await expect(button(list,'Timed caption')).toHaveAttribute('aria-pressed','true')
  await shot('track-scroll-reordered')
}