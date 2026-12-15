/** @jest-environment node */
import { createCanvasStarter, editCanvasLayer, insertCanvasLayer, parseCanvasDocument } from '@/lib/canvas/document'
import { deriveCanvasBindings } from '@/lib/canvas/binding-manifest'
import { frameAssetPlans } from '@/lib/canvas/frame-assets'
import { projection } from '@/lib/canvas/projection'
import { sampleCanvasLayer } from '@/lib/canvas/runtime'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`

it('marks only an editable text owner in Design and does not forward authored edit attributes', () => {
  const starter = createCanvasStarter({title:'Exact source'})
  const withText = (html: string) => parseCanvasDocument(starter.replace('>Exact source</h1>', `>${html}</h1>`))
  const nested = withText('<em contenteditable="true" data-cv-text="0" style="color:blue">Exact source</em>')
  expect(projection(nested,true).html).toMatch(/<em style="color:blue"[^>]* data-cv-text="\d+">Exact source<\/em>/)
  expect(projection(nested,true).html).not.toContain('contenteditable')
  expect(projection(nested).html).not.toContain('data-cv-text')
  expect(projection(withText('Exact <em>source</em>'),true).html).not.toContain('data-cv-text')
  const locked = editCanvasLayer(nested,'headline',{locked:true})
  expect(projection(parseCanvasDocument(locked),true).html).not.toContain('data-cv-text')
})

it('indexes editor-produced font, private SVG, A/V and file with exact selective edits; never copies authored URLs', () => {
  const opaque = `<!-- preserve 🪷 -->\r\n<script>const sample='data-asset-id';</script><style>.hello{color:blue}</style>`
  const starter = createCanvasStarter({title:'Exact source'}).replace('</head>', opaque+'</head>')
  let source = editCanvasLayer(parseCanvasDocument(starter),'headline',{fontAssetId:id(1)})
  for (const [i,kind] of (['svg','video','file','audio','image'] as const).entries()) {
    source = insertCanvasLayer(parseCanvasDocument(source),{kind,id:kind,assetId:id(i+2),inMs:100})
  }
  source = insertCanvasLayer(parseCanvasDocument(source),{kind:'html',id:'markup',html:`<section data-note="data-asset-id"><svg><circle r="3"/></svg></section>`})
  const doc = parseCanvasDocument(source)
  const expected = ['font','svg','video','file','audio','image'].map((kind,i) => ({
    id:id(i+1),kind,layer:i===0?'headline':kind,a:i===0?0:100,b:5000,o:0,
  }))
  expect(deriveCanvasBindings(source)).toEqual(expected)
  expect(frameAssetPlans(doc)).toEqual(expected.flatMap((b,i) => b.kind==='file'?[]:[{id:b.id,kind:b.kind,role:i===0?'font':'media',indices:[i+1]}]))
  expect(editCanvasLayer(doc,'headline',{text:'Only <this>'})).toBe(source.replace('>Exact source</h1>','>Only &lt;this&gt;</h1>'))
  const clip = doc.layers.find(l=>l.id==='video')!, before=source.slice(clip.range.start,clip.range.end)
  const trim = editCanvasLayer(doc,'video',{inMs:400,locked:true})
  const trimmed = parseCanvasDocument(trim), changed=trimmed.layers.find(l=>l.id==='video')!
  expect(trim).toBe(source.replace(before,trim.slice(changed.range.start,changed.range.end)))
  expect(trim).toContain(opaque)
  expect(deriveCanvasBindings(trim)[2]).toEqual({...expected[2],a:400,o:300})
  expect(sampleCanvasLayer(changed,600).mediaSeconds).toBe(0.5)
  expect(()=>editCanvasLayer(trimmed,'video',{inMs:450})).toThrow(/unlock/i)
  expect(frameAssetPlans(trimmed)).toEqual(frameAssetPlans(doc))
  const nested = source.replace(` data-asset-id="${id(2)}"`,'')
  const svg = parseCanvasDocument(nested).layers.find(l=>l.id==='svg')!
  const end = nested.indexOf('</div>',svg.range.start)
  const withChild = parseCanvasDocument(nested.slice(0,end)+`<img data-asset-id="${id(2)}" src="https://example.invalid/unread">`+nested.slice(end))
  expect(frameAssetPlans(withChild)).toEqual(frameAssetPlans(doc))
  const {html} = projection(withChild)
  expect(html).toContain('<circle'); expect(html).toContain('data-cv-font="pending"')
  expect(html.match(/ data-cv-media /g)).toHaveLength(4) // SVG, video, audio, image; never file
  expect(html).not.toMatch(/unread|data-asset-id=|<script/)
  expect(frameAssetPlans(parseCanvasDocument(trim.replace('data-locked="true"','data-in="0"')))).toEqual([])
  const svgRoot = `<svg class="cv-layer cv-svg" data-layer-id="svg" data-asset-id="${id(2)}"/>`
  const directSvg = parseCanvasDocument(starter.replace('</main>',svgRoot+'</main>'))
  expect(frameAssetPlans(directSvg)).toEqual([{id:id(2),kind:'svg',role:'media',indices:[2]}])
  expect(projection(directSvg).html).toMatch(/<div[^>]*data-cv-l="2"[^>]*><span data-cv-fallback="svg">/)
})

it.each([true, false])('uses local type artwork instead of a name, alt or URL, without modifying the draft (design=%s)', design => {
  const locator = 'https://private.invalid/original?token=not-a-label'
  let source = createCanvasStarter({title:'Keep this authored title'})
  for (const [i, kind] of (['image','video','audio','svg','file'] as const).entries()) {
    source = insertCanvasLayer(parseCanvasDocument(source), {id:kind, kind, assetId:id(i+1), name:kind === 'video' ? 'Private video title' : locator})
  }
  source = insertCanvasLayer(parseCanvasDocument(source), {id:'notes',kind:'file',name:'A document',text:'Keep this authored caption'})
  source = insertCanvasLayer(parseCanvasDocument(source), {id:'external',kind:'html',html:`<img src="${locator}" alt="${locator}"><video poster="${locator}"></video><audio src="${locator}"></audio>`})
  const doc = parseCanvasDocument(source), {html} = projection(doc, design)
  for (const [kind,label] of Object.entries({image:'Image unavailable',video:'Video unavailable',audio:'Audio unavailable',svg:'SVG unavailable',file:'File attachment'})) {
    expect(html).toContain(`data-cv-fallback="${kind}"><svg`)
    expect(html).toContain(`<span data-cv-status>${label}</span>`)
  }
  expect(html.match(/data-cv-fallback="image"/g)).toHaveLength(2) // Managed player and disabled external img.
  expect(html).not.toMatch(/private\.invalid|not-a-label|Private video title|\b(?:src|href|poster)=|data-asset-id/)
  expect(html).toContain('Keep this authored title'); expect(html).toContain('Keep this authored caption')
  expect(doc.source).toBe(source); expect(doc.source).toContain(locator)
})
