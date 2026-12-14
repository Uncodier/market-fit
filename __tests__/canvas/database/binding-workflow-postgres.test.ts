/** @jest-environment node */
import { deriveCanvasBindings } from '@/lib/canvas/binding-manifest'
import { editCanvasLayer, parseCanvasDocument } from '@/lib/canvas/document'
import { command, hidden, ids, operation, postgresAvailable, site, snapshot, uuid } from './fixture'
import { admitCanvasTurn, asRole, attest, effects, pin, prepare, refs, screenWrite, useBindingPg, worker } from './binding-fixture'
import { assets, clip, custom, editorScene, hash, inert, sceneBindings, stage, type SourceAsset } from './binding-scene'

;(postgresAvailable ? describe : describe.skip)('C13 mixed editor and scoped agent revisions on PostgreSQL', () => {
  const pg = useBindingPg()
  function mixedCreate() {
    const html = editorScene(), input = {action:'create',title:'Scene',html}, sql = command(101,input)
    const baseline = effects(pg), c = prepare(pg,sql,html,input)
    expect(deriveCanvasBindings(c.html)).toEqual(sceneBindings); attest(pg,101,c)
    expect(effects(pg)).toEqual(baseline)
    const saved = pg.rpc(sql); expect(saved).toMatchObject({saved:true,changed:true,version:1})
    return {id:saved.canvas_id as string,html}
  }
  function pins(canvas:string,v:number,expected:SourceAsset[]) {
    const actual = pg.db(`SELECT jsonb_build_array(asset_id,digest,object_id,object_version) FROM canvas_private.canvas_revision_assets
      WHERE canvas_id='${canvas}' AND version=${v} ORDER BY asset_id`)
    expect(actual.split('\n').map(s=>JSON.parse(s))).toEqual(expected.map(a=>[a.id,a.digest,a.object,a.generation]))
    for (const a of expected) expect(pg.rpc(pin(canvas,v,a))).toEqual({bytes:a.bytes,ext:a.ext,mime:a.mime,digest:a.digest})
  }
  function exact(canvas:string,v:number,html:string) {
    expect(pg.rpc(snapshot(canvas,v))).toMatchObject({canvas_id:canvas,version:v,html,sha256:hash(html),bytes:Buffer.byteLength(html),
      width:320,height:180,duration_ms:5000,runtime_version:'1'})
  }
  it('copies immutable generations at clone/restore and applies only the ordered edits to a reopened copy', () => {
    const {id,html} = mixedCreate(), all = [assets.font,assets.svg,assets.video,assets.audio,assets.file]
    exact(id,1,html); pins(id,1,all); expect(pg.rpc(pin(id,1,assets.decoy))).toEqual(hidden)
    expect(pg.rpc(refs(id,1,'headline'))).toEqual(hidden); expect(pg.rpc(refs(id,1,'file'))).toEqual(hidden)
    expect(pg.db(`SELECT asset_id FROM canvas_private.media_jobs ORDER BY asset_id`)).toBe([assets.video.id,assets.audio.id].join('\n'))
    expect(pg.rpc(refs(id,1,'talk'))).toMatchObject({status:'queued',items:[],coverage:[]})
    for (const who of [ids.collaborator,ids.foreign]) {
      expect(pg.rpc(pin(id,1,assets.font),who)).toEqual(hidden); expect(pg.rpc(refs(id,1,'talk'),who)).toEqual(hidden)
    }
    const copy = pg.rpc(command(102,{action:'clone_version',canvas_id:id,version:1,title:'Branch'})).canvas_id
    expect(copy).not.toBe(id); exact(copy,1,html); pins(copy,1,all)
    const raw = '<p>Interlude</p>'
    expect(pg.rpc(command(103,{action:'replace',canvas_id:copy,expected_version:1,html:raw})).version).toBe(2)
    expect(pg.rpc(pin(copy,2,assets.video))).toEqual(hidden)
    expect(pg.rpc(snapshot(copy,2))).toMatchObject({html:raw,sha256:hash(raw),width:null,height:null,duration_ms:null})
    const restore = pg.rpc(command(104,{action:'restore_version',canvas_id:copy,version:1,expected_version:2}))
    expect(restore).toMatchObject({saved:true,changed:true,canvas_id:copy,version:3}); exact(copy,3,html); pins(copy,3,all)

    const request = uuid(105), owner = 'fixture-executor', instance = admitCanvasTurn(pg,copy,3,request,owner)
    const changes = [{old_text:'>Opening 🎬</h1>',new_text:'>Act I</h1>'},{old_text:'>Act I</h1>',new_text:'>Act II 🌿</h1>'},
      {old_text:'data-in="1000" data-out="4000" data-media-offset-ms="300"',new_text:'data-in="1750" data-out="3250" data-media-offset-ms="1050"'},
      {old_text:` data-asset-id="${assets.svg.id}"`,new_text:''}]
    const patched = html.replace('>Opening 🎬</h1>','>Act II 🌿</h1>').replace(changes[2].old_text,changes[2].new_text).replace(changes[3].old_text,'')
    const input = {action:'patch',canvas_id:copy,expected_version:3,changes}, key = 106
    const sql = screenWrite(request,key,input,owner)
    const baseline = effects(pg), c = prepare(pg,sql,patched,input,request)
    expect(c.html).toContain(inert); expect(c.html).toContain(custom)
    expect(deriveCanvasBindings(c.html)).toEqual(sceneBindings.filter(b=>b.kind!=='svg').map(b=>b.layer==='talk'?{...b,a:1750,b:3250,o:1050}:b))
    expect(pg.rpc(operation(key))).toEqual(hidden); attest(pg,key,c); expect(effects(pg)).toEqual(baseline)
    const saved = pg.rpc(sql); expect(saved).toEqual({canvas_id:copy,version:4,saved:true,changed:true,editor_path:`/canvas/${copy}?version=4`})
    expect(pg.rpc(sql)).toEqual(saved); expect(pg.rpc(operation(key))).toEqual(saved)
    expect(pg.rpc(`SELECT public.inspect_screen_turn('${site}','${request}')`)).toMatchObject({instance_id:instance,status:'running',receipt:saved})
    expect(pg.db(`SELECT operation_id FROM screen_turn_private.effects WHERE request_id='${request}' AND step=1`)).toBe(uuid(key))
    exact(copy,4,patched); exact(copy,3,html); exact(id,1,html); pins(copy,4,all.filter(a=>a!==assets.svg))
    expect(pg.rpc(pin(copy,4,assets.svg))).toEqual(hidden); expect(pg.rpc(pin(copy,3,assets.svg)).digest).toBe(assets.svg.digest)
    expect(parseCanvasDocument(pg.rpc(snapshot(copy,4)).html).layers.find(l=>l.id==='headline')).toMatchObject({text:'Act II 🌿',x:18,inMs:100,outMs:4500})
    expect(pg.db(`SELECT clip_in,clip_out,media_offset FROM canvas_private.media_layers WHERE canvas_id='${copy}' AND version=4 AND layer_id='talk'`)).toBe('1750|3250|1050')
    expect(effects(pg)).toMatchObject({canvases:2,versions:5,ops:5,operation_count:5,pins:19,layers:8,jobs:2,windows:0,spend:0,debits:0,screen:1})
  },30000)

  it('browser replace saves a selective SVG and HTML-layer edit, retaining exact source even when the font is withdrawn', () => {
    const {id,html} = mixedCreate()
    function layer(source:string, name:string) {
      const l = parseCanvasDocument(source).layers.find(item=>item.id===name)!
      return {l,bytes:source.slice(l.range.start,l.range.end)}
    }
    const moved = editCanvasLayer(parseCanvasDocument(html),'svg',{x:74,y:28,inMs:300,outMs:1800})
    const edited = editCanvasLayer(parseCanvasDocument(moved),'card',{x:90,inMs:800,outMs:2100})
    expect(edited).toBe(html.replace(layer(html,'svg').bytes,layer(edited,'svg').bytes).replace(layer(html,'card').bytes,layer(edited,'card').bytes))
    const input = {action:'replace',canvas_id:id,expected_version:1,html:edited}, sql = command(115,input), before = effects(pg)
    const c = prepare(pg,sql,edited,input); attest(pg,115,c); expect(effects(pg)).toEqual(before)
    const saved = pg.rpc(sql); expect(saved).toMatchObject({saved:true,canvas_id:id,version:2}); expect(pg.rpc(sql)).toEqual(saved)
    const reopened = pg.rpc(snapshot(id,2)).html; exact(id,1,html); exact(id,2,edited)
    expect(layer(reopened,'svg').l).toMatchObject({x:74,y:28,inMs:300,outMs:1800})
    expect(layer(reopened,'card').l).toMatchObject({x:90,inMs:800,outMs:2100}); expect(reopened).toContain(custom)
    pg.db(`CREATE POLICY font_withdrawn ON assets AS RESTRICTIVE FOR SELECT TO authenticated USING (id<>'${assets.font.id}')`)
    for (const version of [1,2]) {
      expect(pg.rpc(pin(id,version,assets.font))).toEqual(hidden)
      expect(pg.rpc(pin(id,version,assets.svg))).toMatchObject({digest:assets.svg.digest})
    }
    exact(id,2,edited); expect(effects(pg)).toMatchObject({ops:2,versions:2,pins:10,jobs:2,windows:0,debits:0})
  })

  it('two trims share one job and project only their part of fixture-seeded historical evidence', () => {
    const html = stage(clip+clip.replace('id="talk"','id="cut"').replace('offset-ms="300"','offset-ms="1900"'))
    const input = {action:'create',title:'Trims',html}, sql = command(120,input), c = prepare(pg,sql,html,input)
    expect(effects(pg)).toMatchObject({pins:0,layers:0,jobs:0,refs:0,windows:0,debits:0})
    attest(pg,120,c)
    expect(effects(pg)).toMatchObject({pins:0,layers:0,jobs:0,refs:0,windows:0,debits:0})
    const saved = pg.rpc(sql), id = saved.canvas_id as string; expect(pg.rpc(sql)).toEqual(saved)
    const {video} = assets
    expect(effects(pg)).toMatchObject({jobs:1,pins:1,layers:2,windows:0,spend:0,debits:0})
    const job = pg.db(`SELECT id FROM canvas_private.media_jobs WHERE (canvas_id,version,asset_id,actor,status)=
      ('${id}',1,'${video.id}','${ids.owner}','queued')`)
    expect(job).not.toBe('')
    for (const layer of ['talk','cut']) expect(pg.rpc(refs(id,1,layer))).toMatchObject({status:'queued',items:[],coverage:[]})
    expect(effects(pg)).toMatchObject({refs:0,windows:0,spend:0,debits:0})

    // Model retained evidence, not a successful probe, provider call or charge.
    const frameRow = `INSERT INTO canvas_private.media_refs(job_id,kind,from_ms,to_ms,width,height,jpeg)
      VALUES ('${job}','frame',2000,2000,1,1,decode('/9j/2Q==','base64'))`
    const transcript = `INSERT INTO canvas_private.media_refs(job_id,kind,from_ms,to_ms,excerpt)
      VALUES ('${job}','transcript',0,8000,'Historical excerpt')`
    const window = `INSERT INTO canvas_private.media_windows(job_id,from_ms,to_ms,status) VALUES ('${job}',0,8000,'complete')`
    const ready = `UPDATE canvas_private.media_jobs SET status='ready',reason=NULL,duration=8000,has_audio=true,has_video=true,frames_ok=true WHERE id='${job}'`
    for (const role of ['authenticated',worker]) {
      for (const stmt of [frameRow,transcript,window,ready]) expect(()=>asRole(pg,role,stmt)).toThrow(/42501/)
    }
    pg.db(`BEGIN; ${frameRow}; ${transcript}; ${window}; ${ready}; COMMIT`)
    const read = (layer:string) => pg.rpc(refs(id,1,layer))
    const page = read('talk'); expect(page).toMatchObject({status:'ready',audio:'present',coverage:[{from_ms:1000,to_ms:4000}]})
    expect(page.items).toHaveLength(2)
    expect(page.items).toEqual(expect.arrayContaining([
      expect.objectContaining({kind:'frame',source_from_ms:2000,timeline_from_ms:2700}),
      expect.objectContaining({kind:'transcript',text:'Historical excerpt',source_from_ms:300,source_to_ms:3300,timeline_from_ms:1000,
        timeline_to_ms:4000,window_from_ms:0,window_to_ms:8000})]))
    const frame = page.items.find((r:{kind:string})=>r.kind==='frame')
    expect(read('cut').items).toContainEqual(expect.objectContaining({id:frame.id,source_from_ms:2000,timeline_from_ms:1100}))
    const pixel = `SELECT public.canvas_media_frame('${site}','${id}',1,'talk','${frame.id}')`
    expect(frame).not.toHaveProperty('jpeg') // Pixels require a fresh frame read.
    for (const role of ['authenticated',worker]) {
      expect(()=>asRole(pg,role,`SELECT jpeg,excerpt FROM canvas_private.media_refs WHERE job_id='${job}'`)).toThrow(/42501/)
    }
    expect(()=>asRole(pg,worker,pixel)).toThrow(/42501/)
    expect(pg.rpc(pixel)).toMatchObject({jpeg:'/9j/2Q==',width:1,height:1})
    expect(pg.rpc(pixel,ids.collaborator)).toEqual(hidden); expect(pg.rpc(refs(id,1,'cut'),ids.foreign)).toEqual(hidden)
    expect(pg.rpc(sql)).toEqual(saved); expect(asRole(pg,worker,'SELECT canvas_media_claim() IS NULL')).toBe('t')
    expect(effects(pg)).toMatchObject({ops:1,jobs:1,windows:1,spend:0,debits:0,refs:2})
  })
})
