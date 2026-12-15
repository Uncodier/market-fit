/** @jest-environment node */
import { createHash } from 'node:crypto'
import { chromium, webkit } from 'playwright'
import sharp from 'sharp'
import { createCanvasStarter, insertCanvasLayer, parseCanvasDocument } from '@/lib/canvas/document'
import { frameAssetBytes, frameAssetPlans } from '@/lib/canvas/frame-assets'
import { createFrameDocument, createFrameIdentity, frameSample } from '@/lib/canvas/frame-document'

// The separate route test covers revision authorization. Here exercise actual
// pixel decoding/layout from a host packet, without an app server or network.
it.each([{name:'Chromium',engine:chromium},{name:'WebKit',engine:webkit}])('$name displays checked portrait pixels in the opaque image layer',async({engine})=>{
  const png=await sharp({create:{width:4,height:6,channels:3,background:'#148657'}}).png().toBuffer()
  const digest=createHash('sha256').update(png).digest('hex'), assetId='c0ffee00-0000-4000-8000-000000000007'
  const empty=parseCanvasDocument(createCanvasStarter({title:'Photo',width:640,height:360}))
  const saved=insertCanvasLayer(empty,{id:'photo',kind:'image',assetId,workspaceImageDigest:digest,width:100,height:50})
  const doc=parseCanvasDocument(saved), [plan]=frameAssetPlans(doc), key=createFrameIdentity(), srcdoc=createFrameDocument(doc,'preview',key)
  expect(plan).toMatchObject({kind:'image',workspaceImageDigest:digest}); expect(srcdoc).not.toContain(assetId); expect(srcdoc).not.toContain(digest)
  const browser=await engine.launch(), context=await browser.newContext({viewport:{width:640,height:360}}), requests:string[]=[]
  try {
    await context.route(/^https?:/,route=>{requests.push(route.request().url());return route.abort()})
    const page=await context.newPage()
    await page.setContent('<main></main>')
    await page.evaluate(({srcdoc,token,sample,indices,mime,base64})=>{
      const frame=document.createElement('iframe'), channel=new MessageChannel()
      frame.setAttribute('sandbox','allow-scripts'); frame.setAttribute('referrerpolicy','no-referrer')
      channel.port1.onmessage=({data})=>{
        if(data[0]!==token || data[1]!=='ready') return
        const pose=new Float64Array(sample), bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0))
        channel.port1.postMessage([token,'seek',pose,false,1],[pose.buffer])
        channel.port1.postMessage([token,'asset',indices,mime,bytes.buffer,'media'],[bytes.buffer])
      }
      frame.onload=()=>frame.contentWindow!.postMessage(['canvas-bind-v1',token],'*',[channel.port2])
      frame.srcdoc=srcdoc; document.querySelector('main')!.appendChild(frame)
    },{srcdoc,token:key.session,sample:Array.from(frameSample(doc,300)),indices:plan.indices,mime:'image/png',
      base64:Buffer.from(frameAssetBytes(plan.kind,'image/png',png)).toString('base64')})
    const frame=page.frameLocator('iframe'), img=frame.locator('img[data-cv-media]')
    await img.waitFor({state:'visible',timeout:5000}); await frame.locator('[data-cv-fallback]').waitFor({state:'hidden',timeout:5000})
    const pixels=await img.evaluate((el:HTMLImageElement)=>{
      const c=document.createElement('canvas').getContext('2d')!; c.drawImage(el,0,0)
      return {pixel:Array.from(c.getImageData(1,1,1,1).data),uri:el.src.split(':')[0],origin:self.origin,box:[el.clientWidth,el.clientHeight],
        size:[el.naturalWidth,el.naturalHeight],fit:getComputedStyle(el).objectFit}
    })
    expect(pixels).toEqual({pixel:[20,134,87,255],uri:'blob',origin:'null',box:[100,50],size:[4,6],fit:'contain'})
    expect(requests).toEqual([])
  } finally { await browser.close() }
},20000)