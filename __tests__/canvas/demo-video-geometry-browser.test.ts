/** @jest-environment node */
import { chromium } from 'playwright'
import { parseCanvasDocument } from '@/lib/canvas/document'
import { portraitClip } from './portrait-video-fixture'
import bundleComponents from '../../scripts/e2e/canvas-offline/bundle.cjs'
import { install, origin } from '../../scripts/e2e/canvas-offline/requests.cjs'

test('demo video geometry comes from local bytes, including older IndexedDB rows on a fresh insertion', async () => {
  const browser = await chromium.launch({args:['--disable-background-networking']}), name = 'Portrait study.mp4'
  try {
    const context=await browser.newContext({viewport:{width:1440,height:900}})
    const state=await install(context,await bundleComponents()), page=await context.newPage()
    const apiReads:string[]=[]
    page.setDefaultTimeout(8000)
    page.on('request', r=>{if(/\/(api|rest)\//.test(r.url()))apiReads.push(r.url())})
    await page.goto(`${origin}/canvas/ca000001-0000-4000-8000-000000000001`)
    const shelf=page.getByRole('region',{name:'Asset library'}), tile=shelf.getByRole('button',{name,exact:true})
    await shelf.getByRole('button',{name:'Add asset'}).click()
    const dialog=page.getByRole('dialog',{name:'Add asset'})
    await dialog.locator('input[type=file]').setInputFiles({name,mimeType:'video/mp4',buffer:portraitClip})
    await dialog.getByRole('button',{name:'Confirm'}).click()
    await tile.waitFor()
    await shelf.getByRole('button',{name:'Insert at playhead'}).click()
    const video=page.frameLocator('iframe[title="Canvas design stage"]').locator('video')
    await video.waitFor() // Decode happens in the opaque frame, not the host.
    await video.locator('..').locator('[data-cv-fallback]').waitFor({state:'hidden'})
    expect(await video.evaluate((el:HTMLVideoElement)=>[el.videoWidth,el.videoHeight])).toEqual([48,80])
    await page.getByText('Saved v5',{exact:true}).waitFor()

    // Downgrade only this fixture's size field to model a pre-metadata local row.
    await page.evaluate(async name=>{
      await new Promise<void>((resolve,reject)=>{
        const open=indexedDB.open('makinari-canvas-demo-recordings')
        open.onerror=()=>reject(open.error)
        open.onsuccess=()=>{
          const db=open.result, tx=db.transaction('recordings','readwrite'), store=tx.objectStore('recordings'), get=store.getAll()
          get.onsuccess=()=>{const row=get.result.find(v=>v.name===name);if(!row?.videoSize){tx.abort();return}delete row.videoSize;store.put(row)}
          tx.oncomplete=()=>{db.close();resolve()};tx.onabort=()=>{db.close();reject(Error('Fixture row missing.'))}
        }
      })
    },name)
    await page.reload();await tile.click();await shelf.getByRole('button',{name:'Insert at playhead'}).click()
    await page.getByText('Saved v6',{exact:true}).waitFor()
    await page.getByRole('tab',{name:'Source',exact:true}).click()
    const layers=parseCanvasDocument(await page.getByLabel('HTML source').inputValue()).layers.filter(l=>l.kind==='video')
    expect(layers).toHaveLength(2)
    for(const layer of layers)expect(layer).toMatchObject({name,x:936,y:500,w:48,h:80})
    expect(apiReads).toEqual([]);expect(state.errors).toEqual([])
  }finally{await browser.close()}
},90_000)