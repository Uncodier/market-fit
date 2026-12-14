/** @jest-environment node */
import { CanvasDraftSession } from '@/app/components/canvas/editor/draft-session'
import { dragClip, dragGeometry } from '@/app/components/canvas/editor/geometry'
import { CanvasApiError, CanvasUnknownOutcomeError, type CanvasTransport } from '@/lib/canvas/transport'
import type { CanvasSnapshot } from '@/lib/canvas/contracts'

const id='b34cac33-f581-4d6b-81d5-0772293f41ae'
const snap:CanvasSnapshot={id,title:'Session',version:4,head_version:4,html:'A',width:1920,height:1080,duration_ms:5000,sha256:'0'.repeat(64),bytes:1,runtime_version:null,archived_at:null,permissions:{edit:true,restore:false,create:true,delete:false}}
const saved=(version:number)=>({saved:true,changed:true,canvas_id:id,version,editor_path:`/canvas/${id}?version=${version}`})
function setup(pinned=false){
  const api={newCanvasOperationId:jest.fn(()=>crypto.randomUUID()),getCanvas:jest.fn(),commandCanvas:jest.fn(),getCanvasOperation:jest.fn()}
  const notify=jest.fn(),session=new CanvasDraftSession(api as unknown as CanvasTransport,snap,pinned,notify);return {api,session,notify}
}
afterEach(()=>jest.useRealTimers())
test('clean no-op and undo before debounce do not write; one logical edit coalesces into one revision',async()=>{
  jest.useFakeTimers();const {session:s,api}=setup();expect((await s.flush()).version).toBe(4)
  s.edit('B','A');s.undo();await jest.advanceTimersByTimeAsync(2000);expect(api.commandCanvas).not.toHaveBeenCalled()
  s.redo();s.edit('C','B');api.commandCanvas.mockResolvedValue(saved(5));await jest.advanceTimersByTimeAsync(1001)
  expect(api.commandCanvas).toHaveBeenCalledTimes(1);expect(api.commandCanvas.mock.calls[0].slice(0,2)).toEqual([id,{action:'replace',expected_version:4,html:'C'}])
  expect(s.getState()).toMatchObject({status:'saved',version:5,source:'C'});s.dispose()
})
test('drains coalesced edits arriving in flight in order, without parallel requests',async()=>{
  const {session:s,api}=setup();let ack!:(v:unknown)=>void
  api.commandCanvas.mockImplementationOnce(()=>new Promise(r=>{ack=r})).mockResolvedValueOnce(saved(6))
  s.edit('B','A');const p=s.flush();s.edit('D','B');const q=s.flush();expect(api.commandCanvas).toHaveBeenCalledTimes(1)
  ack(saved(5));expect((await p).version).toBe(6);expect((await q).version).toBe(6)
  expect(api.commandCanvas.mock.calls[1][1]).toEqual({action:'replace',html:'D',expected_version:5});s.dispose()
})
test('ambiguous outcome checks the original ID and does not post again',async()=>{
  const {session:s,api,notify}=setup();api.commandCanvas.mockImplementation((_id,_cmd,key)=>Promise.reject(new CanvasUnknownOutcomeError(key)))
  s.edit('B','A');await expect(s.flush()).rejects.toThrow();expect(s.discard()).toBe(false);expect(s.getState().status).toBe('unknown')
  api.getCanvasOperation.mockResolvedValueOnce(null).mockResolvedValueOnce(saved(5));await expect(s.flush()).rejects.toThrow();expect(notify).not.toHaveBeenCalled()
  await s.flush();expect(api.getCanvasOperation.mock.calls.map(c=>c[0])).toEqual([api.commandCanvas.mock.calls[0][2],api.commandCanvas.mock.calls[0][2]])
  expect(notify).toHaveBeenCalledTimes(1);expect(api.commandCanvas).toHaveBeenCalledTimes(1);s.dispose()
})
test('failed revision check retains draft, forbids automatic overwrite, blocks handoff',async()=>{
  const {session:s,api}=setup();api.commandCanvas.mockRejectedValue(new CanvasApiError('version_conflict',409,8));s.edit('local','A')
  await expect(s.flush()).rejects.toThrow();await expect(s.flush(true)).rejects.toThrow();expect(s.getState()).toMatchObject({version:4,source:'local',status:'conflict'})
  expect(api.commandCanvas).toHaveBeenCalledTimes(1);expect(api.getCanvas).not.toHaveBeenCalled();s.dispose()
})
test('definitive rejection during reconciliation exits unknown without a fresh write',async()=>{
  const {session:s,api}=setup();api.commandCanvas.mockImplementation((_id,_cmd,key)=>Promise.reject(new CanvasUnknownOutcomeError(key)))
  s.edit('B','A');await expect(s.flush()).rejects.toThrow();api.getCanvasOperation.mockRejectedValueOnce(new CanvasApiError('version_conflict',409,5))
  await expect(s.flush()).rejects.toThrow();expect(s.getState()).toMatchObject({status:'conflict',source:'B',version:4});expect(api.commandCanvas).toHaveBeenCalledTimes(1);s.dispose()
})
test('a journaled binding rejection releases the unknown save without destroying or resending the draft',async()=>{
  const {session:s,api}=setup();api.commandCanvas.mockImplementation((_id,_cmd,key)=>Promise.reject(new CanvasUnknownOutcomeError(key)))
  s.edit('B','A');await expect(s.flush()).rejects.toThrow();api.getCanvasOperation.mockRejectedValueOnce(new CanvasApiError('invalid_binding'))
  await expect(s.flush()).rejects.toThrow('marked layers');expect(s.getState()).toMatchObject({status:'failed',source:'B',version:4})
  expect(api.commandCanvas).toHaveBeenCalledTimes(1);s.dispose()
})
test('verify even clean handoff against head; pinned read cannot mutate',async()=>{
  const {session:s,api}=setup();api.getCanvas.mockResolvedValue({...snap,version:5});await expect(s.flush(true)).rejects.toThrow('revision changed');expect(s.getState().status).toBe('conflict')
  const {session:p,api:pinned}=setup(true);pinned.getCanvas.mockResolvedValue(snap);expect(()=>p.edit('B','A')).toThrow();expect((await p.flush(true)).version).toBe(4);expect(pinned.getCanvas).toHaveBeenCalledWith(id,4)
})
test('access loss clears source, while transient failure stays recoverable; callbacks retire on unmount',async()=>{
  const {session:s,api,notify}=setup();s.edit('B','A');api.commandCanvas.mockRejectedValueOnce(new CanvasApiError('asset_unavailable')).mockRejectedValueOnce(new CanvasApiError('forbidden'))
  await expect(s.flush()).rejects.toThrow();expect(s.getState().source).toBe('B');await expect(s.flush()).rejects.toThrow();expect(s.getState()).toMatchObject({source:'',status:'denied'})
  const {session:closing,api:a}=setup();let ack!:(v:unknown)=>void;a.commandCanvas.mockImplementation(()=>new Promise(r=>{ack=r}));closing.edit('E','A');const p=closing.flush();closing.dispose();ack(saved(5));await expect(p).rejects.toThrow('closed');expect(notify).not.toHaveBeenCalled()
})
test('stage coordinate deltas, edge/corner resizing, rotation and clip bounds are explicit',()=>{
  const g={x:20,y:10,w:200,h:100,rotate:0,opacity:1};expect(dragGeometry(g,'move',50/.5,30/.5,false)).toMatchObject({x:120,y:70})
  expect(dragGeometry(g,'se',50,2,true)).toMatchObject({x:20,y:10,w:250,h:125});expect(dragGeometry(g,'w',22,44,false)).toMatchObject({x:42,w:178,h:100})
  expect(dragGeometry({...g,rotate:90},'e',0,20,false)).toMatchObject({w:220,h:100,x:10,y:20})
  expect(dragClip(100,300,500,450,'clip')).toEqual({inMs:300,outMs:500});expect(dragClip(100,300,500,-450,'out')).toEqual({inMs:100,outMs:101})
})