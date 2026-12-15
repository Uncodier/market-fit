const assert = require('node:assert/strict')
const {expect} = require('@playwright/test')
const {origin, ids} = require('./requests.cjs')
const {button, expectOrdinaryRobots} = require('./browser.cjs')
const {expectAssistantHeader} = require('./assistant-header.cjs')

module.exports = async function assistantTurn({page, state, measure, shot}) {
  const instance = '40000000-0000-4000-8000-000000000004', requests = []
  state.robotsFrameFixture = 'new-instance-control'
  let release
  state.assistant = body => {
    requests.push(body)
    return new Promise(resolve => { release = text => resolve({
      success: true, status: 'completed', request_id: body.request_id, instance_id: instance,
      screen_key: 'canvases', resource: {kind: 'canvas', id: ids.id, version: state.version}, text,
    }) })
  }

  const url = `${origin}/canvas/${ids.id}`
  await page.goto(url)
  const pane = page.getByLabel('Robots assistant', {exact:true})
  const selectionMode = button(pane.getByRole('group', {name:'Assistant mode', exact:true}), 'Canvas selection')
  const log = page.getByRole('log', {name:'Private Robots conversation'})
  const dock = page.locator('.chat-input-container'), thinking = log.getByText(/^Thinking(?:…)?$/)
  const expectOneNativeChat = async () => {
    // The ordinary instance may stay mounted behind the native private conversation.
    await expect(selectionMode).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('iframe[title="Robots conversation"]')).toBeHidden()
    await expect(page.locator('[aria-label="Robots assistant"] iframe:visible')).toHaveCount(0)
    await expect(page.getByRole('log', {includeHidden:true})).toHaveCount(1)
    await expect(dock).toHaveCount(1)
    await expect(log).toBeVisible()
  }
  const timeline = page.getByRole('region', {name:'Timeline'}), input = page.getByRole('textbox', {name:'Message to Robots'})
  await expect(selectionMode).toHaveAttribute('aria-pressed', 'false')
  await expectOrdinaryRobots(page)
  measure(await expectAssistantHeader(page, false))
  assert.equal(requests.length, 0)
  const shelf = page.getByRole('complementary', {name:'Project sidebar'})
  await shelf.getByRole('tab', {name:'Insert'}).click()
  await button(shelf, 'Add triangle').click()
  await expect(button(timeline, 'Triangle')).toHaveAttribute('aria-pressed', 'true')
  await expectOneNativeChat()
  assert.equal(requests.length, 0)
  measure(await expectAssistantHeader(page, true))
  const question = 'What is selected?', answer = 'The selected layer is Triangle.'
  await input.fill(question); await input.press('Enter')
  await expect.poll(() => requests.length).toBe(1)
  const row = (role, requestId) => log.locator(`[data-timeline-item-id="${role}-${requestId}"]`)
  const firstRow = row('user', requests[0].request_id)
  await expect(firstRow.getByText(question, {exact:true})).toBeInViewport()
  await expect(thinking).toBeVisible()
  const originalRow = await firstRow.evaluateHandle(el => el)
  assert.equal(state.version, 2)
  const layerId = requests[0].screen_context.selection[0].id
  assert.match(layerId, /^[a-f0-9-]{36}$/)
  assert.ok(state.html.includes(`data-layer-id="${layerId}"`))
  assert.deepEqual(requests[0].screen_context, {schema_version:1, screen_key:'canvases',
    resource:{kind:'canvas',id:ids.id,version:2}, selection:[{kind:'layer',id:layerId}], view:{mode:'design',playhead_ms:0}})
  await button(timeline, 'Accent').click()
  release(answer)
  const reply = row('answer', requests[0].request_id).getByText(answer, {exact:true})
  await expect(reply).toBeInViewport()
  await expect(thinking).toHaveCount(0)
  assert.ok(await firstRow.evaluate((el, original) => el === original, originalRow),
    'Changing layers and completing the turn must preserve the mounted prompt row')
  await originalRow.dispose()
  const gapAboveComposer = () => reply.evaluate(el =>
    document.querySelector('[data-assistant-shortcuts]').getBoundingClientRect().top - el.getBoundingClientRect().bottom)
  // A short thread belongs with its composer, not up against the pane header.
  await expect.poll(gapAboveComposer).toBeGreaterThanOrEqual(0)
  await expect.poll(gapAboveComposer).toBeLessThan(100)
  const shortReplyGap = await gapAboveComposer()
  await shot('canvas-private-header-desktop', pane)
  await expect(input).toBeEnabled()
  await input.fill('Describe this one'); await button(page,'Send').click()
  await expect.poll(() => requests.length).toBe(2)
  assert.equal(requests[1].instance_id,instance)
  assert.notEqual(requests[0].request_id,requests[1].request_id)
  assert.deepEqual(requests[1].screen_context.selection,[{kind:'layer',id:'accent'}])
  await page.setViewportSize({width:390,height:844})
  await expect(page.getByRole('dialog',{name:'Robots assistant'})).toBeVisible()
  await expectOneNativeChat()
  const end = 'End of the detailed answer.'
  release('Line of detailed text.\n'.repeat(75) + end)
  const detailed = row('answer', requests[1].request_id).getByText(end, {exact:false})
  await expect(detailed).toBeAttached()
  const bottomGap = () => log.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight)
  await expect.poll(bottomGap).toBeLessThanOrEqual(1)
  assert.ok(await log.evaluate(el => el.scrollTop) > 0, 'Long replies must scroll inside the pane')
  await expect.poll(() => detailed.evaluate(el => {
    const lastLine = document.createRange()
    lastLine.selectNodeContents(el); const rect = Array.from(lastLine.getClientRects()).at(-1)
    return rect && rect.bottom > el.closest('[role=log]').getBoundingClientRect().top &&
      rect.bottom <= document.querySelector('[data-assistant-shortcuts]').getBoundingClientRect().top
  })).toBe(true)
  await log.evaluate(el => { el.scrollTop = 0 })
  await dock.getByRole('button', {name:'Jump to latest log'}).click()
  await expect.poll(bottomGap).toBeLessThanOrEqual(1)
  const finalGap = await bottomGap()
  await expect(input).toBeEnabled()
  measure(await expectAssistantHeader(page, true))
  await shot('canvas-private-header-narrow', pane)
  await selectionMode.click()
  await expect(selectionMode).toHaveAttribute('aria-pressed', 'false')
  await expectOrdinaryRobots(page)
  measure(await expectAssistantHeader(page, false))
  await expect(input).toBeHidden()
  await page.setViewportSize({width:1440,height:900})
  await button(timeline, 'Headline').click()
  await expect(selectionMode).toHaveAttribute('aria-pressed', 'false')
  assert.equal(page.url(),url); assert.equal(await page.evaluate(() => window.scrollY),0)
  assert.equal(requests.length,2); assert.equal(state.writes.length,1)
  measure({turns:requests.length, layers:requests.map(r=>r.screen_context.selection[0].id), shortReplyGap, bottomGap:finalGap})
}