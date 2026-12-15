/** @jest-environment node */
import { canvasDatabase, ids, postgresAvailable, create, site, snapshot, history, command } from './database/fixture'
import { projectList, projectHistory, projectSnapshot, savedReceipt } from '@/lib/canvas/api/rpc'
import { receiptSchema } from '@/lib/canvas/contracts'
jest.mock('server-only', () => ({}))

const pg=canvasDatabase()
;(postgresAvailable ? describe : describe.skip)('Canvas database → actual HTTP projection contracts',()=>{
  beforeAll(()=>{pg.start();pg.setup();pg.enable()})
  afterAll(()=>pg.stop())
  it('opens, updates and re-reads the exact acknowledged source from a PostgreSQL receipt',()=>{
    const source='<!doctype html>\n<!-- 💬 -->\n<h1>Spring</h1>'
    const v1=receiptSchema.parse(savedReceipt(pg.rpc(create(9001,source,'Spring'))))
    const page=projectList(pg.rpc(`SELECT public.canvas_collection('${site}')`))
    expect(page.items).toHaveLength(1);expect(page.items[0]).toMatchObject({id:v1.canvas_id,title:'Spring',head_version:1})
    expect(page.items[0]).not.toHaveProperty('html');expect(page.permissions.create).toBe(true)
    const first=projectSnapshot(pg.rpc(snapshot(v1.canvas_id)),v1.canvas_id,null);expect(first.html).toBe(source);expect(first.bytes).toBe(Buffer.byteLength(source))
    const v2=savedReceipt(pg.rpc(command(9002,{action:'patch',canvas_id:v1.canvas_id,expected_version:1,changes:[{old_text:'Spring',new_text:'Summer'}]})))
    expect(v2.version).toBe(2);expect(projectSnapshot(pg.rpc(snapshot(v1.canvas_id,1)),v1.canvas_id,1)).toMatchObject({html:source,head_version:2,permissions:{edit:false}})
    expect(projectHistory(pg.rpc(history(v1.canvas_id))).items.map(r=>[r.version,r.producer])).toEqual([[2,'editor'],[1,'editor']])
    expect(pg.rpc(snapshot(v1.canvas_id),ids.foreign)).toHaveProperty('error')
  })
})