import { fireEvent, render, screen } from '@testing-library/react'
import { InsertPalette } from '@/app/components/canvas/editor/InsertPalette'
import { CustomFragmentDialog } from '@/app/components/canvas/editor/CustomFragmentDialog'
import { createCanvasStarter, insertCanvasLayer, parseCanvasDocument } from '@/lib/canvas/document'
import type { ShelfLayer } from '@/app/components/canvas/editor/shelf-drag'

const button=(name:string)=>screen.getByRole('button',{name})
test('recording cards click to open the teleprompter and drag without creating a layer',()=>{
  const insert=jest.fn(),startDrag=jest.fn(),onRecord=jest.fn()
  const onCustom=jest.fn()
  const {rerender}=render(<InsertPalette canEdit insert={insert} startDrag={startDrag} onRecord={onRecord} onCustom={onCustom}/>)
  for(const kind of ['audio','video']){
    const tile=button(`New ${kind}`)
    expect(tile.className).toBe(button('Add title').className)
    expect(tile).toHaveAttribute('draggable','true')
    fireEvent.dragStart(tile)
    expect(startDrag.mock.lastCall![1]).toEqual({type:'recording',kind})
    fireEvent.click(tile)
    expect(onRecord).toHaveBeenLastCalledWith(kind)
  }
  expect(insert).not.toHaveBeenCalled()
  rerender(<InsertPalette canEdit={false} insert={insert} startDrag={startDrag} onRecord={onRecord} onCustom={onCustom}/>)
  expect(button('New audio')).toBeDisabled()
  expect(button('New video')).toHaveAttribute('draggable','false')
})

test('preset cards emit the same valid editable layer for click and drag',()=>{
  const insert=jest.fn(),startDrag=jest.fn()
  render(<InsertPalette canEdit insert={insert} startDrag={startDrag} onCustom={jest.fn()}/>)
  for(const name of ['title','box','lower third','circle','triangle']){
    const tile=button(`Add ${name}`);expect(tile).toHaveAttribute('draggable','true')
    fireEvent.dragStart(tile);fireEvent.click(tile)
    const layer:ShelfLayer=insert.mock.lastCall![0];expect(startDrag.mock.lastCall![1]).toEqual({type:'layer',layer})
    const html=insertCanvasLayer(parseCanvasDocument(createCanvasStarter({title:'Showcase'})),{...layer,id:'added'})
    expect(parseCanvasDocument(html).layers.at(-1)).toMatchObject({id:'added',editable:true,kind:layer.kind})
  }
})

test('the image card opens the picker flow without adding an empty image layer',()=>{
  const insert=jest.fn(),startDrag=jest.fn(),onImage=jest.fn()
  const props={insert,startDrag,onCustom:jest.fn(),onImage}
  const view=render(<InsertPalette canEdit {...props}/>)
  const tile=button('Add image')
  expect(tile).toHaveAttribute('draggable','true')
  fireEvent.dragStart(tile)
  expect(startDrag.mock.lastCall![1]).toEqual({type:'image'})
  fireEvent.click(tile)
  expect(onImage).toHaveBeenCalledTimes(1)
  expect(insert).not.toHaveBeenCalled()
  view.rerender(<InsertPalette canEdit={false} {...props}/>)
  expect(tile).toBeDisabled()
  expect(tile).toHaveAttribute('draggable','false')
  expect(button('Add triangle')).toBeDisabled()
})

test('the custom card matches the preset tiles and drags without inserting any markup',()=>{
  const insert=jest.fn(),startDrag=jest.fn(),onCustom=jest.fn()
  render(<InsertPalette canEdit insert={insert} startDrag={startDrag} onCustom={onCustom}/>)
  const tile=button('Custom HTML or SVG')
  expect(tile.className).toBe(button('Add title').className)
  expect(tile).toHaveAttribute('draggable','true')
  fireEvent.dragStart(tile)
  expect(startDrag.mock.lastCall![1]).toEqual({type:'custom'})
  expect(onCustom).not.toHaveBeenCalled()
  fireEvent.click(tile)
  expect(onCustom).toHaveBeenCalledTimes(1)
  expect(insert).not.toHaveBeenCalled()
})

test('the custom dialog previews an inert copy but submits the original source',()=>{
  const insert=jest.fn(),close=jest.fn()
  render(<CustomFragmentDialog canEdit onInsert={insert} onClose={close} restoreFocus={jest.fn()}/>)
  expect(screen.getByRole('dialog',{name:'Insert custom HTML or SVG'})).toBeInTheDocument()
  const submit=button('Insert fragment')
  expect(submit).toBeDisabled()
  const original='<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="12" fill="#537d75"/></svg><!--original-->'
  fireEvent.change(screen.getByLabelText('Fragment type'),{target:{value:'svg'}})
  fireEvent.change(screen.getByLabelText('Fragment name'),{target:{value:'Badge'}})
  fireEvent.change(screen.getByLabelText('Fragment markup'),{target:{value:original}})
  const frame=screen.getByTitle<HTMLIFrameElement>('Custom block preview');expect(frame).toHaveAttribute('sandbox','')
  expect(frame.srcdoc).toContain('<circle');expect(frame.srcdoc).not.toContain('<!--original-->');expect(frame.srcdoc).toContain("default-src 'none'")
  fireEvent.click(submit)
  expect(insert.mock.calls).toEqual([[{kind:'svg',name:'Badge',html:original}]])
  expect(close).toHaveBeenCalledTimes(1)
  fireEvent.change(screen.getByLabelText('Fragment markup'),{target:{value:'<p>Note</p><img alt="Poster" src="https://example.test/photo"><script>/* authored */</script>'}})
  expect(frame.srcdoc).toContain('Note');expect(frame.srcdoc).not.toMatch(/example\.test|<script|<img\b|authored/)
})