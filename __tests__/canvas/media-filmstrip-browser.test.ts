/** @jest-environment node */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium, webkit } from 'playwright'
import ts from 'typescript'
import { createCanvasStarter, insertCanvasLayer, parseCanvasDocument } from '@/lib/canvas/document'
import { filmstripCamera, filmstripSamples } from '@/lib/canvas/filmstrip'

// Two seconds of synthetic VP8: red, then blue. No system encoder required at test time.
const webm = 'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAP1EU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHYTbuMU6uEElTDZ1OsggElTbuMU6uEHFO7a1OsggPM7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsirXsYMPQkBNgI1MYXZmNjIuMTIuMTAyV0GNTGF2ZjYyLjEyLjEwMkSJiECfQAAAAAAAFlSua8iuAQAAAAAAAD/XgQFzxYgQdqJl4eGXVpyBACK1nIN1bmSIgQCGhVZfVlA4g4EBI+ODhAX14QDgkLCBILqBIJqBAlWwhFW5gQESVMNn/HNzoGPAgGfImkWjh0VOQ09ERVJEh41MYXZmNjIuMTIuMTAyc3PWY8CLY8WIEHaiZeHhl1ZnyKFFo4dFTkNPREVSRIeUTGF2YzYyLjI4LjEwMiBsaWJ2cHhnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjAyLjAwMDAwMDAwMAAfQ7Z1QiDngQCjvoEAAIAQAwCdASogACAAAEcIhYWIhYSIAgICdaoD+AP6AghZDL0A/v1u8//jmTcwxP+Obf/xYTwOKMj/8VEAo5WBAGQAsQEABRCsABgAGFgv9AAIcACjlYEAyACxAQAFEKwAGAAYWC/0AAhwAKOVgQEsALEBAAUQrAAYABhYL/QACHAAo5WBAZAAsQEABRCsABgAGFgv9AAIcACjlYEB9ACxAQAFEKwAGAAYWC/0AAhwAKOVgQJYALEBAAUQrAAYABhYL/QACHAAo5WBArwAsQEABRAQFGAAYWC/0AAhwACjlYEDIACxAQAFEKwAGAAYWC/0AAhwAKOVgQOEALEBAAUQrAAYABhYL/QACHAAo7eBA+iAMAIAnQEqIAAgAAQHCIWFiIWEiBWCAAqSuadA/vJmr//64D//nAf/84D+Zb/1VT1+KTGAo5eBBEwA0QEAEBCsABgAHkAv9AAC9gDkQKOVgQSwALEBABAQrAAYABhYL/QACHAAo5WBBRQAsQEAEBCsABgAGFgv9AAIcACjlYEFeACxAQAQEKwAGAAYWC/0AAhwAKOVgQXcALEBABAQrAAYABhYL/QACHAAo5WBBkAAsQEAEBCsABgAGFgv9AAIcACjmYEGpADRAQAQEBAUYAB5R//QAhl5oJLDyACjlYEHCACxAQAQEKwAGAAYWC/0AAhwAKOVgQdsALEBABAQrAAYABhYL/QACHAAHFO7a6S7j7OBALeK94EB8YIBpvCBA7uRs4ID6LeL94EB8YIBpvCCARI='

declare global {
  interface Window { paintMediaFilmstrip: typeof import('@/app/components/canvas/editor/media-filmstrip').paintMediaFilmstrip }
}

test.each([{name:'Chromium',engine:chromium},{name:'WebKit',engine:webkit}])('paints actual first and later video frames with one paused decoder in $name',async({engine})=>{
  const browser=await engine.launch(), context=await browser.newContext(), requests:string[]=[]
  const harness='http://localhost/filmstrip'
  await context.route('**/*',route=>{
    const url=route.request().url()
    if (url === harness) return route.fulfill({contentType:'text/html',body:'<canvas width="192" height="64"></canvas>'})
    if (url.startsWith('blob:')) return route.continue()
    requests.push(url);return route.abort()
  })
  try {
    const base=parseCanvasDocument(createCanvasStarter({title:'Video test'}))
    const doc=parseCanvasDocument(insertCanvasLayer(base,{id:'shot',kind:'video',outMs:2000,width:32,height:32}))
    const samples=filmstripSamples(doc.layers.at(-1)!,2)
    const file=resolve(__dirname,'../../app/components/canvas/editor/media-filmstrip.ts')
    const script=ts.transpileModule(readFileSync(file,'utf8'),{
      compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS},
    }).outputText
    const page=await context.newPage()
    await page.goto(harness)
    await page.addScriptTag({content:`(()=>{const exports={},require=()=>({filmstripCamera:${filmstripCamera.toString()}});${script}\nwindow.paintMediaFilmstrip=exports.paintMediaFilmstrip})()`})
    const evidence=await page.evaluate(async({webm,samples})=>{
      const canvas=document.querySelector('canvas')!, ctx=canvas.getContext('2d')!
      const url=URL.createObjectURL(new Blob([Uint8Array.from(atob(webm),c=>c.charCodeAt(0))],{type:'video/webm'}))
      const originalPlay=HTMLMediaElement.prototype.play
      let played=0
      HTMLMediaElement.prototype.play=function(){played++;return originalPlay.call(this)}
      try {
        await window.paintMediaFilmstrip(canvas,'video',undefined,url,samples,new AbortController().signal,()=>{})
        return {first:[...ctx.getImageData(48,32,1,1).data],last:[...ctx.getImageData(144,32,1,1).data],played}
      } finally {HTMLMediaElement.prototype.play=originalPlay;URL.revokeObjectURL(url)}
    },{webm,samples})
    expect(evidence.first[0]).toBeGreaterThan(220)
    expect(evidence.first[2]).toBeLessThan(25)
    expect(evidence.last[2]).toBeGreaterThan(220)
    expect(evidence.last[0]).toBeLessThan(65)
    expect(evidence.played).toBe(0)
    expect(requests.filter(url=>!url.startsWith('blob:'))).toEqual([])
  } finally {await browser.close()}
},20000)