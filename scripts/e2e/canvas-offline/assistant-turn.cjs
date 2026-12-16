const assert = require('node:assert/strict')
const {expect} = require('@playwright/test')
const {origin, ids} = require('./requests.cjs')
const {button, expectOrdinaryRobots} = require('./browser.cjs')
const {expectAssistantHeader} = require('./assistant-header.cjs')

module.exports = async function assistantTurn({page, state, measure, shot}) {
  const instance = '40000000-0000-4000-8000-000000000004', requests = []
  state.robotsFrameFixture = 'normal-turn'
  let release
  state.assistant = body => { requests.push(body); return new Promise(resolve => { release = resolve }) }
  const url = `${origin}/canvas/${ids.id}`
  await page.goto(url)
  const pane = page.getByLabel('Robots assistant', {exact:true}), frame = pane.locator('iframe[title="Robots conversation"]').contentFrame()
  const input = frame.getByRole('textbox', {name:'Ordinary draft'}), timeline = page.getByRole('region', {name:'Timeline'})
  await expectOrdinaryRobots(page)
  await input.fill('Update this layer')
  const shelf = page.getByRole('complementary', {name:'Project sidebar'})
  await shelf.getByRole('tab', {name:'Insert'}).click()
  await button(shelf, 'Add triangle').click()
  await expect(input).toHaveValue('Update this layer')
  await expect(button(timeline, 'Triangle')).toHaveAttribute('aria-pressed', 'true')
  assert.equal(requests.length,0)
  measure(await expectAssistantHeader(page))
  await button(frame,'Send').click()
  await expect.poll(() => requests.length).toBe(1)
  const first = requests[0], id = first.canvas_hint.selection[0].id
  assert.equal(state.version,2); assert.equal(first.message,'Update this layer'); assert.equal(first.instance_id,instance)
  assert.deepEqual(first.canvas_hint,{canvas_id:ids.id,version:2,read_only:false,selection:[{kind:'layer',id}],playhead_ms:0})
  assert.match(id,/^[a-f0-9-]{36}$/); assert.ok(state.html.includes(`data-layer-id="${id}"`))
  assert.deepEqual(JSON.parse(first.context).host_screen,{key:'canvasEditor',title:'Canvas editor'})
  assert.ok(!JSON.stringify(first).includes('data-layer-id')); assert.equal(first.screen_context,undefined)
  await button(timeline, 'Accent').click()
  const text = 'Updated the selected layer.', version = ++state.version
  release({canvas_private:true, assistant_response:text, canvas_receipt:{saved:true,changed:true,canvas_id:ids.id,version,editor_path:`/canvas/${ids.id}?version=${version}`}})
  await expect(frame.getByText(text,{exact:true})).toBeVisible()
  await expect(frame.getByRole('link',{name:'View saved version 3'})).toHaveAttribute('href',`/canvas/${ids.id}?version=3`)
  await expect(page.getByRole('banner').getByText('Saved v3')).toBeVisible()
  await button(timeline,'Accent').click()
  await pane.getByRole('button',{name:/^Using selection:/}).click()
  await input.fill('Describe the composition'); await button(frame,'Send').click()
  await expect.poll(() => requests.length).toBe(2)
  const second = requests[1]
  assert.equal(second.instance_id,first.instance_id); assert.notEqual(second.request_id,first.request_id)
  assert.deepEqual(second.canvas_hint,{canvas_id:ids.id,version:3,read_only:false,selection:[]})
  release({canvas_private:true,assistant_response:'A layered composition.'})
  await expect(frame.getByText('A layered composition.')).toBeVisible(); await expectOrdinaryRobots(page)
  await page.setViewportSize({width:390,height:844}); await expect(page.getByRole('dialog',{name:'Robots assistant'})).toBeVisible()
  measure(await expectAssistantHeader(page)); await shot('canvas-ordinary-header-narrow',pane)
  assert.equal(page.url(),url); assert.equal(requests.length,2); assert.equal(state.writes.length,1)
  measure({turns:requests.length, head:state.version})
}
