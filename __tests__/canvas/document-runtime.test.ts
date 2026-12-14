/** @jest-environment node */
import { createCanvasStarter, deleteCanvasLayer, duplicateCanvasLayer, editCanvasLayer, insertCanvasLayer, parseCanvasDocument, reorderCanvasLayer, wrapCanvasSelection } from '@/lib/canvas/document'
import { sampleCanvasLayer, stepCanvasFrame } from '@/lib/canvas/runtime'
import { posePatchAtTime } from '@/lib/canvas/pose-edit'

const starter = createCanvasStarter({title:'Launch 🟢'})
const open = (html=starter) => parseCanvasDocument(html)
const headline = (html:string) => open(html).layers.find(l=>l.id==='headline')!

it('renders the SQL starter with exact integer geometry, trimmed escaped title and a fixed runtime',()=>{
  const html=createCanvasStarter({title:'  <A & B>\n',width:101,height:53,duration_ms:1,fps:60})
  expect(html).toContain('style="--x:6px;--y:17px;--w:88px;--h:13px;color:white;font-size:4px">&lt;A &amp; B&gt;</h1>')
  expect(open(html)).toMatchObject({width:101,height:53,durationMs:1,managed:true,diagnostics:[]})
  expect(open().source).toBe(starter); expect(editCanvasLayer(open(),'headline',{ x:120,locked:false,keys:[] })).toBe(starter)
})

it('replaces only one indexed text span, including CRLF, astral chars, nested inline markup and entities',()=>{
  const source=starter.replace('<body>',`<!--🐝--><style>.note{color:#aaa}</style>\r\n<script>const x = 'Launch 🟢'</script><body>`)
    .replace('>Launch 🟢</h1>',`> <!--keep--><b data-element-id='word'>L&#97;unch 🟢</b>\t</h1>`)
  const doc=open(source), l=doc.layers[1]
  expect(l.text).toBe('Launch 🟢'); expect(l.elements[0]).toMatchObject({id:'word',tag:'b'})
  expect(source.slice(l.elements[0].range.start,l.elements[0].range.end)).toBe("<b data-element-id='word'>L&#97;unch 🟢</b>")
  expect(editCanvasLayer(doc,'headline',{text:`Hi </b> & "you"`})).toBe(source.replace('L&#97;unch 🟢','Hi &lt;/b&gt; &amp; "you"'))
  expect(()=>editCanvasLayer(open(source.replace('</b>','</b>suffix')),'headline',{text:'unsafe flatten'})).toThrow(/rich text/i)
  expect(editCanvasLayer(doc,'headline',{ text:'Launch 🟢' })).toBe(source)
})

it('changes targeted styles and attrs without reserializing a neighboring declaration, quotes, unknown siblings or comment',()=>{
  const source=starter.replace('style="--x:120px;',`STYLE = '--custom:var(--something, "a;b"); --x : 120px ;`).replace('font-size:90px"','font-size:90px\'')
  expect(editCanvasLayer(open(source),'headline',{ x:33,style:{'font-size':'40px'},name:`A > "'&` })).toBe(source.replace('--x : 120px ;','--x : 33px ;').replace('font-size:90px','font-size:40px').replace('data-name="Headline"','data-name="A &gt; &quot;&#39;&amp;"'))
  const locked=editCanvasLayer(open(),'headline',{locked:true}); expect(()=>editCanvasLayer(open(locked),'headline',{x:5})).toThrow(/unlock/i)
  expect(headline(editCanvasLayer(open(locked),'headline',{locked:false})).locked).toBe(false)
})

it('fails closed on unsupported/ambiguous targets; stale indexes never change another draft',()=>{
  const dup=starter.replace('data-layer-id="backdrop"','data-layer-id="headline"')
  expect(()=>deleteCanvasLayer(open(dup),'headline')).toThrow(/ambiguous/)
  expect(open(starter.replace('data-cv-runtime="1"','data-cv-runtime="2"')).managed).toBe(false)
  expect(headline(starter.replace('data-name="Headline"','data-name="Headline" data-name="Second"')).editable).toBe(false)
  expect(headline(starter.replace('--x:120px','--x:calc(2px + 3px)')).editable).toBe(false)
  expect(headline(starter.replace('--x:120px','left:99px;--x:120px')).editable).toBe(false)
  expect(headline(starter.replace('data-out="5000"','data-out="0"')).editable).toBe(false)
  expect(headline(starter.replace('data-in="0"',`data-keys='[{"t":0,"x":3},{"t":0,"x":4}]'`)).editable).toBe(false)
  const doc=open(); doc.source+='\n';expect(()=>editCanvasLayer(doc,'headline',{text:'new'})).toThrow(/source changed/)
})

it('adds/wraps on explicit opt-in, duplicates with fresh IDs, reorders and deletes exact subtrees',()=>{
  const raw='<!DOCTYPE html><body><article><svg><circle r="3"/></svg></article>\n<!-- x --></body>'
  const plain=open(raw); expect(plain.managed).toBe(false)
  const added=insertCanvasLayer(plain,{id:'new',kind:'text',text:'<Hi>'}); expect(added).toContain('<article><svg><circle r="3"/></svg></article>\n<!-- x -->'); expect(open(added).layers[0].text).toBe('<Hi>')
  const wrapped=wrapCanvasSelection(plain,{start:raw.indexOf('<article'),end:raw.indexOf('</article>')+10},'svg-layer'); expect(open(wrapped).layers[0].elements).toHaveLength(3)
  const dup=duplicateCanvasLayer(open(),'headline','again');expect(open(dup).layers.map(l=>l.id)).toEqual(['backdrop','headline','again'])
  const front=reorderCanvasLayer(open(dup),'headline','forward');expect(open(front).layers.map(l=>l.id)).toEqual(['backdrop','again','headline'])
  expect(deleteCanvasLayer(open(dup),'again')).toBe(starter)
  expect(()=>insertCanvasLayer(open(),{id:'bad',kind:'html',html:'</div></main>outside'})).toThrow(/ambiguous/)
})

it('matches C3 play/seek samples, half-open bounds and independent per-property easing without mutations',()=>{
  const source=editCanvasLayer(open(),'headline',{y:440,inMs:1000,enter:'fade',enterMs:300,exit:'slide-up',exitMs:200,
    keys:[{t:0,y:440},{t:1000,y:400},{t:1000,x:1000,ease:'ease-in'}]})
  const l=headline(source), saved=JSON.stringify(l);expect(sampleCanvasLayer(l,999).visible).toBe(false)
  expect(sampleCanvasLayer(l,1000)).toMatchObject({visible:true,opacity:0,y:440})
  expect(sampleCanvasLayer(l,1150)).toMatchObject({visible:true,opacity:0.5,y:434})
  expect(sampleCanvasLayer(l,1500).x).toBeCloseTo(120+(1000-120)*0.31536,1)
  expect(sampleCanvasLayer(l,2000).y).toBe(400);expect(sampleCanvasLayer(l,4900).y).toBe(388)
  expect(sampleCanvasLayer(l,5000).visible).toBe(false);expect(JSON.stringify(l)).toBe(saved)
  expect(stepCanvasFrame(33,1,30,5000)).toBe(67);expect(stepCanvasFrame(0,-1,30,5000)).toBe(0)
})

it('keeps keys local on move, requires positive confirmation to discard on trim, maps media offsets',()=>{
  const s=editCanvasLayer(open(),'headline',{inMs:100,outMs:3000,keys:[{t:10,x:55},{t:100,x:60}]})
  const moved=editCanvasLayer(open(s),'headline',{inMs:300,outMs:3200});expect(headline(moved).keys).toEqual(headline(s).keys)
  expect(()=>editCanvasLayer(open(moved),'headline',{inMs:350})).toThrow(/confirm/i)
  expect(headline(editCanvasLayer(open(moved),'headline',{inMs:350,discardKeys:true})).keys).toEqual([{t:50,x:60}])
  const media=open(starter.replace('cv-text','cv-video').replace('data-in="0"','data-in="1000" data-media-offset-ms="3000"'))
  expect(sampleCanvasLayer(media.layers[1],3000).mediaSeconds).toBe(5)
  expect(headline(editCanvasLayer(media,'headline',{inMs:1500})).mediaOffsetMs).toBe(3500)
})

it('edits the explicit or implicit starting value per track without shifting later keys',()=>{
  const keys=[{t:0,y:10,opacity:0.5},{t:500,x:150,y:50}]
  const doc=open(editCanvasLayer(open(),'headline',{inMs:400,outMs:2000,keys})), layer=doc.layers[1]
  const patch=posePatchAtTime(layer,400,{x:20,y:30,opacity:0.5})
  expect(patch).toEqual({x:20,keys:[{t:0,y:30,opacity:0.5},keys[1]]})
  const updated=headline(editCanvasLayer(doc,layer.id,patch))
  expect(sampleCanvasLayer(updated,650)).toMatchObject({x:85,y:40,opacity:0.5})
  expect(posePatchAtTime(updated,650,{x:85})).toEqual({})
  for(const invalidTime of [399,400.5,2000])expect(()=>posePatchAtTime(layer,invalidTime,{x:50})).toThrow(/playhead/)
  expect(layer.keys).toEqual(keys)
})