/** @jest-environment node */
import { chromium, webkit, type Browser } from 'playwright'
import { createCanvasStarter, editCanvasLayer, insertCanvasLayer, parseCanvasDocument } from '@/lib/canvas/document'
import { createFrameDocument, createFrameIdentity, frameSample, type FrameMode } from '@/lib/canvas/frame-document'
import { frameAssetBytes } from '@/lib/canvas/frame-assets'

// No app server, credentials, origin requests or real media. Exercise an actual
// opaque browsing context and its one-use port, not a jsdom iframe simulation.
declare global { interface Window { cvTest: { events: unknown[][]; port:MessagePort } } }
const synthetic = `<style>.nested{color:blue;background:url(https://example.invalid/image)}</style>
  <a href="https://example.invalid/page" target="_top"><span class="nested" data-element-id="nested">Selectable</span></a>
  <script>document.body.dataset.authored='ran'</script><img src="https://example.invalid/image" alt="Unavailable">
  <meta http-equiv="refresh" content="0;url=https://example.invalid/page"><iframe src="https://example.invalid/embed"></iframe>`
const initial=parseCanvasDocument(createCanvasStarter({title:'Browser',width:640,height:360}))
const raw=insertCanvasLayer(initial,{id:'fragment',kind:'html',html:synthetic,x:0,y:0})
const adjusted=editCanvasLayer(parseCanvasDocument(raw),'fragment',{enter:'fade',enterMs:1000})
const doc=parseCanvasDocument(insertCanvasLayer(parseCanvasDocument(adjusted),{id:'sound',kind:'audio',assetId:'00000000-0000-4000-8000-000000000001'}))
function silentWave() {
  const pcm=Buffer.alloc(44+16000);pcm.write('RIFF');pcm.writeUInt32LE(pcm.length-8,4);pcm.write('WAVEfmt ',8);pcm.writeUInt32LE(16,16);pcm.writeUInt16LE(1,20);pcm.writeUInt16LE(1,22);pcm.writeUInt32LE(8000,24);pcm.writeUInt32LE(16000,28);pcm.writeUInt16LE(2,32);pcm.writeUInt16LE(16,34);pcm.write('data',36);pcm.writeUInt32LE(16000,40)
  return new Uint8Array(frameAssetBytes('audio','audio/wav',pcm))
}

describe.each([{name:'Chromium',engine:chromium},{name:'WebKit',engine:webkit}])('Canvas local $name isolation',({engine})=>{
  let browser:Browser
  beforeAll(async()=>{browser=await engine.launch({headless:true})},30000)
  afterAll(async()=>{await browser?.close()})
  it.each(['design','preview'] as FrameMode[])('%s allows only the pinned display runtime, local media, and scoped design selection',async(mode)=>{
    const context=await browser.newContext({offline:true,viewport:{width:640,height:360}}), requests:string[]=[]
    context.setDefaultTimeout(5000)
    await context.route('**/*',route=>{requests.push(route.request().url());return route.abort()})
    try {
      const page=await context.newPage(), identity=createFrameIdentity(), srcdoc=createFrameDocument(doc,mode,identity)
      await page.setContent('<!doctype html><body style="margin:0"><main id="stage"></main></body>')
      await page.evaluate(({srcdoc,session})=>{
        const f=document.createElement('iframe');f.style.cssText='width:640px;height:360px;border:0';f.setAttribute('sandbox','allow-scripts');f.referrerPolicy='no-referrer'
        const c=new MessageChannel();window.cvTest={events:[],port:c.port1};c.port1.onmessage=e=>window.cvTest.events.push(e.data)
        f.onload=()=>{f.contentWindow!.postMessage(['canvas-bind-v1',session],'*',[c.port2])};f.srcdoc=srcdoc;document.getElementById('stage')!.appendChild(f)
      },{srcdoc,session:identity.session})
      await page.waitForFunction(()=>window.cvTest.events.some(m=>m[1]==='ready'))
      const child=page.frames().find(f=>f.parentFrame()===page.mainFrame())!
      expect(await page.evaluate(()=>document.querySelector('iframe')!.contentDocument)).toBeNull()
      expect(await child.evaluate(()=>({origin:self.origin,authored:document.body.dataset.authored,links:document.querySelectorAll('a,form,iframe,object,embed').length}))).toEqual({origin:'null',authored:undefined,links:0})
      await page.evaluate(({session,packet,audio})=>{
        const data=new Float64Array(packet), bytes=new Uint8Array(audio)
        window.cvTest.port.postMessage([session,'seek',data,false,.35],[data.buffer]);window.cvTest.port.postMessage([session,'asset',[3],'audio/wav',bytes.buffer,'media'],[bytes.buffer])
      },{session:identity.session,packet:Array.from(frameSample(doc,500)),audio:Array.from(silentWave())})
      await child.waitForFunction(()=>document.querySelector<HTMLElement>('[data-cv-l="2"]')!.style.opacity==='0.5')
      const nested=child.getByText('Selectable',{exact:true});await nested.click()
      if(mode==='design') {
        await page.waitForFunction(()=>window.cvTest.events.some(m=>m[1]==='select'))
        expect(await page.evaluate(()=>window.cvTest.events.at(-1))).toEqual([identity.session,'select',2,doc.layers[2].elements.findIndex(e=>e.id==='nested')])
      } else expect(await page.evaluate(()=>window.cvTest.events)).toEqual([[identity.session,'ready']])
      // A host overlay can ask what was clicked, but only the frame can hit-test its painted DOM.
      const point=await nested.evaluate(el=>{const r=el.getBoundingClientRect();return [(r.x+r.width/2)/innerWidth,(r.y+r.height/2)/innerHeight]})
      await page.evaluate(({token,point})=>{
        const port=window.cvTest.port
        for(const m of [[token,'pick','select',1.1,.5],[token,'pick','save',...point],['old','pick','select',...point]])port.postMessage(m)
        port.postMessage([token,'pick','select',...point])
      },{token:identity.session,point})
      if(mode==='design'){
        await page.waitForFunction(()=>window.cvTest.events.length>=3)
        const events=await page.evaluate(()=>window.cvTest.events)
        expect(events).toHaveLength(3);expect(events[2]).toEqual(events[1])
      }
      // This WebKit build cannot decode WAV in an opaque srcdoc (MEDIA_ERR_SRC_NOT_SUPPORTED).
      // Never loosen its sandbox. Chromium exercises actual seek; WebKit must either
      // seek or settle on the safe unsupported-codec state without acquiring a URL.
      await child.waitForFunction(webkit=>{const a=document.querySelector('audio')!;return a.readyState>=1 && Math.abs(a.currentTime-.5)<.01 || webkit && a.error?.code===4},engine===webkit)
      if (await child.evaluate(()=>document.querySelector('audio')!.error!==null)) {
        expect(engine).toBe(webkit);expect(await child.evaluate(()=>document.querySelector<HTMLElement>('[data-cv-l="3"] [data-cv-fallback]')!.hidden)).toBe(false)
      }
      expect(await child.evaluate(()=>{const a=document.querySelector('audio')!;return a.paused && a.muted && a.src.startsWith('blob:')})).toBe(true)
      expect(await child.evaluate(()=>document.querySelector('audio')!.volume)).toBeCloseTo(.35)
      expect(requests.filter(url=>!url.startsWith('blob:'))).toEqual([]);expect(child.url()).toBe('about:srcdoc');expect(page.url()).toBe('about:blank')
      if(mode==='preview')expect(await page.evaluate(()=>window.cvTest.events)).toEqual([[identity.session,'ready']])
      await page.evaluate(()=>{window.cvTest.port.close();document.querySelector('iframe')!.remove()})
      expect(page.frames()).toHaveLength(1)
    } finally {await context.close()}
  },30000)
})