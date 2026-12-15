import { act, renderHook } from '@testing-library/react'
import { randomUUID } from 'node:crypto'
import { TextEncoder } from 'node:util'
import { useClipTransfer } from '@/app/components/canvas/editor/clip-transfer'
import { CanvasClock } from '@/app/components/canvas/editor/clock'
import { CanvasDraftSession } from '@/app/components/canvas/editor/draft-session'
import { createCanvasStarter, parseCanvasDocument } from '@/lib/canvas/document'
import type { CanvasSnapshot } from '@/lib/canvas/contracts'
import type { CanvasTransport } from '@/lib/canvas/transport'

beforeAll(() => {
  if (!crypto.randomUUID) Object.defineProperty(crypto,'randomUUID',{value:randomUUID})
  if (!globalThis.TextEncoder) Object.assign(globalThis,{TextEncoder})
})

test('the copied clip survives an editor remount but cannot be pasted by another workspace or actor', () => {
  const html = createCanvasStarter({title:'Source object',duration_ms:5000})
  const current = parseCanvasDocument(html), sourceId = crypto.randomUUID(), destinationId = crypto.randomUUID()
  const makeSession = (id: string, source: string) => {
    const snapshot: CanvasSnapshot = {id,title:'Test',width:1920,height:1080,duration_ms:5000,html:source,version:1,head_version:1,
      sha256:'0'.repeat(64),bytes:source.length,runtime_version:'1',archived_at:null,permissions:{edit:true,create:true,restore:false,delete:false}}
    return new CanvasDraftSession({} as CanvasTransport,snapshot,false,jest.fn())
  }
  const source = makeSession(sourceId,html), dest = makeSession(destinationId,createCanvasStarter({title:'Destination',duration_ms:5000}))
  const clock = new CanvasClock(), select = jest.fn()
  const start = renderHook(()=>useClipTransfer({scope:'actor:a',session:source,clock,selected:current.layers[1],select,allowed:true}))
  try {
    clock.seek(2000)
    act(()=>start.result.current.split())
    const right = parseCanvasDocument(source.getState().source).layers.at(-1)!
    const fragment = renderHook(()=>useClipTransfer({scope:'actor:a',session:source,clock,selected:right,select,allowed:true}))
    act(()=>fragment.result.current.copy())
    start.unmount(); fragment.unmount(); source.dispose()
    clock.seek(1000)
    const target = renderHook(({scope})=>useClipTransfer({scope,session:dest,clock,select,allowed:true}),{initialProps:{scope:'actor:b'}})
    expect(target.result.current.canPaste).toBe(false)
    target.rerender({scope:'other-actor:a'}); expect(target.result.current.canPaste).toBe(false)
    target.rerender({scope:'actor:a'}); expect(target.result.current.canPaste).toBe(true)
    act(()=>target.result.current.paste())
    const after = parseCanvasDocument(dest.getState().source).layers.at(-1)!
    expect([after.name,after.inMs,after.outMs]).toEqual([right.name,1000,4000])
    expect(after.id).not.toBe(right.id)
    expect(dest.canUndo).toBe(true)
    dest.undo()
    expect(parseCanvasDocument(dest.getState().source).layers).toHaveLength(2)
    target.unmount()
  } finally { source.dispose(); dest.dispose() }
})