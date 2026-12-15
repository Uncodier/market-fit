/** @jest-environment node */
import { chromium, webkit, type Browser } from 'playwright'
import sharp from 'sharp'
import { createCanvasStarter, editCanvasLayer, insertCanvasLayer, parseCanvasDocument } from '@/lib/canvas/document'
import { filmstripSamples } from '@/lib/canvas/filmstrip'
import { canvasLayerThumbnail } from '@/lib/canvas/layer-thumbnail'

describe.each([{name:'Chromium',engine:chromium},{name:'WebKit',engine:webkit}])('timeline artwork in local $name',({engine})=>{
  let browser: Browser
  beforeAll(async()=>{browser=await engine.launch({headless:true})},30000)
  afterAll(async()=>{await browser?.close()})

  test('paints the projected SVG and HTML, not a label, at full and narrow clip widths',async()=>{
    const context=await browser.newContext({offline:true,viewport:{width:400,height:300}}), requests:string[]=[]
    await context.route('**/*',route=>{requests.push(route.request().url());return route.abort()})
    try {
      const starter=parseCanvasDocument(createCanvasStarter({title:'Canvas'}))
      const svg=parseCanvasDocument(insertCanvasLayer(starter,{id:'vector',kind:'svg',width:100,height:100,
        html:'<svg width="100%" height="100%" viewBox="0 0 100 100"><circle cx="50" cy="50" r="42" fill="#d4211a"/><image href="https://example.invalid/image"/><script>document.body.dataset.ran="yes"</script></svg>'}))
      const doc=parseCanvasDocument(insertCanvasLayer(svg,{id:'block',kind:'html',width:360,height:120,
        html:'<section style="width:100%;height:100%;background:#176a47" onclick="blocked()"><b>Speaker</b></section>'}))
      const page=await context.newPage()
      await page.setContent('<main style="display:flex;align-items:flex-start;gap:8px"></main>')
      for (const [i,width] of [[2,112],[2,24],[3,112]]) {
        const srcDoc=canvasLayerThumbnail(doc,doc.layers[i],filmstripSamples(doc.layers[i],1),{width,height:36})!
        await page.evaluate(({srcDoc,width})=>{
          const frame=document.createElement('iframe')
          frame.setAttribute('sandbox','');frame.referrerPolicy='no-referrer'
          frame.style.cssText=`width:${width}px;height:36px;border:0`;frame.srcdoc=srcDoc
          document.querySelector('main')!.appendChild(frame)
        },{srcDoc,width})
      }
      await page.frameLocator('iframe').nth(2).getByText('Speaker').waitFor()
      expect(await page.evaluate(()=>Array.from(document.querySelectorAll('iframe'),f=>f.contentDocument))).toEqual([null,null,null])
      for (const [i,expected] of [[0,[0xd4,0x21,0x1a]],[1,[0xd4,0x21,0x1a]],[2,[0x17,0x6a,0x47]]] as const) {
        const screenshot=await page.locator('iframe').nth(i).screenshot(), {data,info}=await sharp(screenshot).removeAlpha().raw().toBuffer({resolveWithObject:true})
        const center=(Math.floor(info.height/2)*info.width+Math.floor(info.width/2))*info.channels
        expect([...data.subarray(center,center+3)]).toEqual(expected)
      }
      expect(requests).toEqual([])
    } finally {await context.close()}
  },30000)

  test('shows different poses in consecutive tiles, including movement, scale and opacity',async()=>{
    const context=await browser.newContext({offline:true,viewport:{width:400,height:160}})
    try {
      const starter=parseCanvasDocument(createCanvasStarter({title:'Canvas'}))
      const src=insertCanvasLayer(starter,{id:'box',kind:'box',x:0,y:0,width:40,height:40})
      const doc=parseCanvasDocument(editCanvasLayer(parseCanvasDocument(src),'box',{
        style:{background:'#ff0000'},keys:[{t:1600,x:40},{t:2300,opacity:1},{t:4999,x:80,w:60,h:60,opacity:.5}],
      }))
      const layer=doc.layers.at(-1)!, samples=filmstripSamples(layer,3)
      const page=await context.newPage()
      await page.setContent('<main></main>')
      await page.evaluate(srcDoc=>{
        const frame=document.createElement('iframe');frame.setAttribute('sandbox','')
        frame.style.cssText='width:300px;height:60px;border:0';frame.srcdoc=srcDoc
        document.querySelector('main')!.appendChild(frame)
      },canvasLayerThumbnail(doc,layer,samples,{width:300,height:60})!)
      await page.frameLocator('iframe').locator('[data-time-ms="4999"]').waitFor()
      const {data,info}=await sharp(await page.locator('iframe').screenshot()).removeAlpha().raw().toBuffer({resolveWithObject:true})
      const pixel=(x:number,y:number)=>[...data.subarray((y*info.width+x)*info.channels,(y*info.width+x)*info.channels+3)]
      expect(pixel(16,30)).toEqual([255,0,0])
      expect(pixel(85,30)).toEqual([139,146,157])
      expect(pixel(286,30)[0]).toBeGreaterThan(190)
      expect(pixel(286,30)[1]).toBeGreaterThan(55)
      expect(pixel(215,30)).toEqual([139,146,157])
    } finally {await context.close()}
  },20000)
})