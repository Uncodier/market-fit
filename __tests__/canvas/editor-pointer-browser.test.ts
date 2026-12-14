/** @jest-environment node */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'
import { chromium, webkit, type Browser } from 'playwright'
import type * as Geometry from '@/app/components/canvas/editor/geometry'
import type { CanvasGeometry } from '@/lib/canvas/model-types'

declare global { interface Window { pointerGeometry: typeof Geometry; poseTest:{pose:CanvasGeometry;commits:number;parentHits:number} } }

// Load the actual pointer-coordinate code under CSS transforms, without an app
// server, authentication context, provider, stored cookies or outgoing requests.
const script=(file:string)=>ts.transpileModule(readFileSync(resolve(__dirname,`../../app/components/canvas/editor/${file}.ts`),'utf8'),{
  compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS},
}).outputText
const bundle=`(()=>{let exports={};${script('clock')}\nconst clock=exports;exports={};const require=()=>clock;${script('geometry')}\nwindow.pointerGeometry=exports})()`
describe.each([{name:'Chromium',engine:chromium},{name:'WebKit',engine:webkit}])('editor pointers in local $name',({engine})=>{
  let browser:Browser
  beforeAll(async()=>{browser=await engine.launch({headless:true})},30000)
  afterAll(async()=>{await browser?.close()})
  test('captured resize exits the handle, preserves ratio, and commits once in logical stage coordinates',async()=>{
    const ctx=await browser.newContext({offline:true,viewport:{width:900,height:600}}),requests:string[]=[]
    await ctx.route('**/*',r=>{requests.push(r.request().url());return r.abort()})
    try{
      const page=await ctx.newPage();await page.setContent('<main style="transform-origin:0 0;transform:scale(.5)"><section style="width:1000px;height:600px;position:relative"><button style="position:absolute;left:200px;top:100px;width:32px;height:32px">Resize</button></section></main>')
      await page.addScriptTag({content:bundle});await page.evaluate(()=>{
        const g=window.pointerGeometry,section=document.querySelector('section')!,handle=document.querySelector('button')!
        const state=window.poseTest={pose:{x:0,y:0,w:200,h:100,rotate:0,opacity:1},commits:0,parentHits:0}
        document.querySelector('main')!.onpointerdown=()=>{state.parentHits++}
        handle.onpointerdown=e=>{
          e.stopPropagation();const delta=g.captureStagePointer(handle,section,1000,e.pointerId,e.clientX,e.clientY)
          if(!delta)return
          const base=state.pose
          handle.onpointermove=p=>{const {dx,dy}=delta(p.clientX,p.clientY);state.pose=g.dragGeometry(base,'se',dx,dy,p.shiftKey)}
          handle.onpointerup=()=>{state.commits++;handle.onpointerup=null;handle.onpointermove=null}
        }
      })
      const b=(await page.getByRole('button',{name:'Resize'}).boundingBox())!,x=b.x+b.width/2,y=b.y+b.height/2
      await page.mouse.move(x,y);await page.keyboard.down('Shift');await page.mouse.down();await page.mouse.move(x+50,y+2,{steps:5})
      expect(await page.evaluate(()=>window.poseTest)).toMatchObject({pose:{x:0,y:0,w:300,h:150},commits:0,parentHits:0})
      await page.mouse.up();await page.keyboard.up('Shift');expect(await page.evaluate(()=>window.poseTest.commits)).toBe(1);expect(requests).toEqual([])
    }finally{await ctx.close()}
  },20000)
})