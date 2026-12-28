import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AuthorPanel } from '@/app/contracts/author/panel'
import { aiConfigured, confirmSources, propose } from '@/app/contracts/author/ai'
import { changeLibrary, listLibrary, readLibrary } from '@/app/contracts/author/library'
import { lineDiff } from '@/app/contracts/author/diff'
import type { Item } from '@/app/contracts/author/schema'

jest.mock('@/app/contracts/author/ai',()=>({aiConfigured:jest.fn(),confirmSources:jest.fn(),propose:jest.fn()}))
jest.mock('@/app/contracts/author/library',()=>({changeLibrary:jest.fn(),listLibrary:jest.fn(),readLibrary:jest.fn()}))

const source={site:'00000000-0000-4000-8000-000000000001',actor:'00000000-0000-4000-8000-000000000002'}
const props={source,disabled:false,body:'Original',onChange:jest.fn()}
const item:Item={id:'00000000-0000-4000-8000-000000000003',revision:2,kind:'template',title:'Standard',body:'Delivery {{term}}',status:'approved'}
const review={body:'New wording',summary:'Check term',inconsistencies:['Date mismatch'],fields:['Signer'],obligations:['Disclose changes']}
const click = (name:string) => fireEvent.click(screen.getByRole('button',{name}))
const fill = (label:string,text:string) => fireEvent.change(screen.getByLabelText(label),{target:{value:text}})

beforeEach(()=>{
  jest.clearAllMocks()
  jest.mocked(aiConfigured).mockResolvedValue({data:true})
  jest.mocked(propose).mockResolvedValue({data:review})
  jest.mocked(confirmSources).mockResolvedValue({data:true})
  jest.mocked(listLibrary).mockResolvedValue({data:{rows:[item],more:false}})
  jest.mocked(readLibrary).mockResolvedValue({data:item})
})

async function openLibrary(kind:'template'|'clause') {
  click(kind==='template' ? 'Site templates' : 'Clause library')
  click(`Browse ${kind}s`)
  fireEvent.click(await screen.findByRole('button',{name:'Open Standard'}))
  await screen.findByText(item.body)
}

test('template library shows its format and saves the selected standard size',async()=>{
  jest.mocked(changeLibrary).mockResolvedValueOnce({error:'Save not confirmed.'})
  render(<AuthorPanel {...props}/>)
  click('Site templates')
  click('Browse templates')
  expect(await screen.findByRole('table',{name:'Templates'})).toHaveTextContent('A4 · 210 × 297 mm')
  click('New template')
  const size=screen.getByRole('combobox',{name:/Page size/})
  expect(size).toBeRequired()
  fireEvent.change(size,{target:{value:'Legal'}})
  fireEvent.change(screen.getByLabelText('Reusable title'),{target:{value:'Terms'}})
  fireEvent.change(screen.getByLabelText('Reusable text'),{target:{value:'Scope'}})
  fireEvent.click(screen.getByRole('checkbox'))
  click('Save template draft')
  expect(await screen.findByRole('alert')).toHaveTextContent('Save not confirmed.')
  expect(changeLibrary).toHaveBeenCalledWith(source,expect.objectContaining({kind:'template',paper_size:'Legal'}))
})

test('approved template replacement requires review and exact source revalidation before applying',async()=>{
  const onPaperChange=jest.fn()
  jest.mocked(readLibrary).mockResolvedValueOnce({data:{...item,paper_size:'Letter'}})
  render(<AuthorPanel {...props} onPaperChange={onPaperChange}/>)
  expect(listLibrary).not.toHaveBeenCalled()
  await openLibrary('template')
  click('Replace with template')
  expect(screen.getByText('Unresolved variables')).toBeInTheDocument()
  expect(screen.getByRole('region',{name:'Proposed changes'})).toHaveTextContent('− Original+ Delivery {{term}}')
  expect(props.onChange).not.toHaveBeenCalled()
  jest.mocked(confirmSources).mockResolvedValueOnce({error:'Approval withdrawn'})
  click('Apply to document')
  expect(await screen.findByRole('alert')).toHaveTextContent('Approval withdrawn')
  expect(onPaperChange).not.toHaveBeenCalled()
  expect(props.onChange).not.toHaveBeenCalled()
  click('Apply to document')
  await waitFor(()=>expect(props.onChange).toHaveBeenCalledWith(item.body))
  expect(onPaperChange).toHaveBeenCalledWith('Letter')
  expect(confirmSources).toHaveBeenCalledWith(source,{item:{id:item.id,revision:2},quoteId:undefined},undefined)
  expect(changeLibrary).not.toHaveBeenCalled()
  expect(propose).not.toHaveBeenCalled()
})

test('the embedded picker keeps required text and lets the user exclude optional clauses',async()=>{
  const link={id:item.id,title:'Notice',revision:2,body:'Include notice',custom:null,required:true}
  jest.mocked(readLibrary).mockResolvedValueOnce({data:{...item,clauses:[link,{...link,id:'optional',title:'Mediation',body:'Optional wording',required:false}]}})
  render(<AuthorPanel {...props}/>)
  click('Site templates');click('Browse templates')
  fireEvent.click(await screen.findByRole('button',{name:'Open Standard'}))
  expect(await screen.findByRole('checkbox',{name:/Notice/})).toBeDisabled()
  fireEvent.click(screen.getByRole('checkbox',{name:/Mediation/}))
  click('Replace with template');click('Apply to document')
  await waitFor(()=>expect(props.onChange).toHaveBeenCalledWith(`${item.body}\n\nInclude notice`))
})

test('draft clauses require explicit approval before use, then append without overwriting text',async()=>{
  const clause:Item={...item,kind:'clause',status:'draft'}
  jest.mocked(readLibrary).mockResolvedValueOnce({data:clause}).mockResolvedValueOnce({data:{...clause,status:'approved',revision:3}})
  jest.mocked(changeLibrary).mockResolvedValue({data:{id:item.id,revision:3}})
  render(<AuthorPanel {...props}/>)
  await openLibrary('clause')
  expect(screen.queryByText('Insert clause')).toBeNull()
  click('Approve for reuse')
  expect(changeLibrary).not.toHaveBeenCalled()
  click('Confirm approve')
  fireEvent.click(await screen.findByRole('button',{name:'Insert clause'}))
  expect(changeLibrary).toHaveBeenCalledWith(source,{action:'approve',item:{id:item.id,revision:2}})
  click('Apply to document')
  await waitFor(()=>expect(props.onChange).toHaveBeenCalledWith(`Original\n\n${item.body}`))
})

test('AI review needs explicit consent and discards stale previews across edits and sites',async()=>{
  const view=render(<AuthorPanel {...props} quoteId={item.id}/>)
  click('AI draft & review')
  await screen.findByLabelText('Action')
  fill('Action','review'); fill('Agreement type','Services'); fill('Jurisdiction','Texas')
  expect(screen.getByText('Preview AI proposal').closest('button')).toBeDisabled()
  fireEvent.click(screen.getByLabelText(/I authorize/))
  fireEvent.click(screen.getByLabelText(/Include linked quote/))
  expect(screen.getByLabelText(/I authorize/)).not.toBeChecked()
  fireEvent.click(screen.getByLabelText(/I authorize/))
  click('Preview AI proposal')
  await screen.findByText('Date mismatch')
  expect(propose).toHaveBeenCalledWith(source,expect.objectContaining({consent:true,operation:'review',body:'Original',quoteId:item.id}))
  expect(screen.getByText('Disclose changes')).toBeInTheDocument()
  expect(screen.getByText('Signer')).toBeInTheDocument()
  view.rerender(<AuthorPanel {...props} quoteId={item.id} body="Manual changes"/>)
  expect(screen.getByRole('button',{name:'Apply to document'})).toBeDisabled()
  view.rerender(<AuthorPanel {...props} source={{...source,site:item.id}} quoteId={item.id}/>)
  expect(screen.queryByText('Date mismatch')).toBeNull()
  expect(props.onChange).not.toHaveBeenCalled()
})

test('AI draft sends a pinned approved reference, not current text or an unselected quote',async()=>{
  render(<AuthorPanel {...props} quoteId={item.id}/>)
  await openLibrary('template')
  click('Use with AI')
  await screen.findByLabelText('Action')
  fill('Action','draft'); fill('Agreement type','Services'); fill('Jurisdiction','Texas')
  fireEvent.click(screen.getByLabelText(/I authorize/))
  click('Preview AI proposal')
  await screen.findByText('Date mismatch')
  expect(propose).toHaveBeenCalledWith(source,expect.objectContaining({item:{id:item.id,revision:2},body:'',quoteId:undefined}))
  click('Discard proposal')
  await screen.findByLabelText('Action')
  expect(screen.getByLabelText(/I authorize/)).not.toBeChecked()
  expect(props.onChange).not.toHaveBeenCalled()
})

test.each([['','One'],['A\nB\nC','A\nD\nC'],['\n\n','\n'],['Start\nEnd','Start\nEnd\n'],['A\n'.repeat(1000),'B\n'.repeat(1000)]])(
  'diff reconstructs both versions exactly %#',(first,last)=>{
    const edits=lineDiff(first,last)
    expect(edits.filter(e=>e.kind!=='add').map(e=>e.value).join('')).toBe(first)
    expect(edits.filter(e=>e.kind!=='remove').map(e=>e.value).join('')).toBe(last)
  })