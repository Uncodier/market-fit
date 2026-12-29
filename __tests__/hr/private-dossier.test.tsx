import '@testing-library/jest-dom'
import { act, fireEvent, render, screen, within, waitFor } from '@testing-library/react'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { PrivateDossier } from '@/app/hr/dossier/private-dossier'
import { openDossier, saveField } from '@/app/hr/dossier/actions'
import { useSite } from '@/app/context/SiteContext'

jest.mock('@/app/context/SiteContext', () => ({ useSite:jest.fn() }))
jest.mock('@/app/hr/dossier/actions', () => ({ openDossier:jest.fn(),saveField:jest.fn() }))
jest.mock('@/app/components/navigation/NavigationLink', () => ({ NavigationLink:() => null }))
const site = '00000000-0000-4000-8000-000000000001', actor = '00000000-0000-4000-8000-000000000002', employee = '00000000-0000-4000-8000-000000000003'
it('does not offer private dossier access from a direct URL during a demo',()=>{
  jest.clearAllMocks();localStorage.setItem('currentSiteId','demo-habituall')
  try {
    ;(useSite as jest.Mock).mockReturnValue({currentSite:{id:site},requestScope:{siteId:site,actorId:actor}})
    render(<PrivateDossier employee={employee}/>,{wrapper:LocalizationProvider})
    expect(screen.getByRole('alert')).toBeVisible();expect(screen.queryByRole('button')).toBeNull()
    expect(openDossier).not.toHaveBeenCalled()
  } finally { localStorage.removeItem('currentSiteId') }
})
it('requires deliberate open, hides unauthorized sections, and drops private state on identity change', async () => {
  const context = (actorId:string) => (useSite as jest.Mock).mockReturnValue({currentSite:{id:site},requestScope:{siteId:site,actorId}})
  context(actor)
  jest.mocked(openDossier).mockResolvedValueOnce({ name:'Employee',capabilities:['read_fields'],documents:[],events:[],
    fields:[{ id:employee,label:'Contact',kind:'text',value:'Private value',purpose:'Emergency' }] })
  const { rerender } = render(<PrivateDossier employee={employee} />, { wrapper: LocalizationProvider })
  expect(openDossier).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole('button',{name:'Open private dossier'}))
  expect(await screen.findByText('Private value')).toBeInTheDocument(); expect(screen.queryByText('Private documents')).toBeNull()
  expect(screen.queryByRole('button',{name:'Save'})).toBeNull(); expect(screen.queryByText('Recent dossier access')).toBeNull()
  context(employee); rerender(<PrivateDossier employee={employee} />); expect(screen.queryByText('Private value')).toBeNull()
  jest.mocked(openDossier).mockResolvedValueOnce(null); fireEvent.click(screen.getByRole('button',{name:'Open private dossier'}))
  expect(await screen.findByText(/Dossier unavailable/)).toBeInTheDocument(); expect(screen.queryByText('Private value')).toBeNull()
})

it('confirms clearing in a labelled dialog and never reopens a retired dossier after an in-flight change',async()=>{
  jest.clearAllMocks();(useSite as jest.Mock).mockReturnValue({currentSite:{id:site},requestScope:{siteId:site,actorId:actor}})
  const record={name:'River',capabilities:['read_fields','write_fields'],documents:[],events:[],fields:[{id:employee,label:'Contact',kind:'text' as const,value:'Confidential',purpose:'Emergency'}]}
  let opened!: (data:typeof record)=>void,complete!: (value:boolean)=>void
  jest.mocked(openDossier).mockReturnValueOnce(new Promise(resolve=>{opened=resolve}))
  const {rerender}=render(<PrivateDossier employee={employee}/>,{wrapper:LocalizationProvider})
  fireEvent.click(screen.getByRole('button',{name:'Open private dossier'}))
  expect(screen.getByRole('status',{name:'Working…'})).toHaveAttribute('aria-busy','true')
  await act(async()=>opened(record))
  fireEvent.click(screen.getByText('Confidential'))
  expect(screen.getByRole('textbox',{name:'New value for Contact'})).toHaveValue('Confidential')
  fireEvent.click(screen.getByRole('button',{name:'Cancel'}))
  const trigger=screen.getByRole('button',{name:'Clear'});fireEvent.click(trigger)
  let modal=screen.getByRole('alertdialog',{name:'Clear'});expect(modal).toHaveAccessibleDescription('Clear Contact for this employee?')
  fireEvent.click(within(modal).getByRole('button',{name:'Cancel'}));expect(saveField).not.toHaveBeenCalled();await waitFor(()=>expect(trigger).toHaveFocus())
  fireEvent.click(trigger);modal=screen.getByRole('alertdialog')
  jest.mocked(saveField).mockReturnValueOnce(new Promise(resolve=>{complete=resolve}))
  const confirm=within(modal).getByRole('button',{name:'Clear'});act(()=>{fireEvent.click(confirm);fireEvent.click(confirm)})
  expect(saveField).toHaveBeenCalledTimes(1);expect(saveField).toHaveBeenCalledWith({employee,actor,site},{field:employee,value:null})
  expect(within(modal).getByRole('button',{name:'Cancel'})).toBeDisabled()
  rerender(<PrivateDossier employee={actor}/>);expect(screen.queryByRole('alertdialog')).toBeNull()
  await act(async()=>complete(true));expect(openDossier).toHaveBeenCalledTimes(1);expect(screen.queryByText('Confidential')).toBeNull()
})

it('keeps private field drafts in the editor and returns focus to the field action after a successful save',async()=>{
  jest.clearAllMocks();(useSite as jest.Mock).mockReturnValue({currentSite:{id:site},requestScope:{siteId:site,actorId:actor}})
  jest.mocked(openDossier).mockResolvedValue({name:'River',capabilities:['read_fields','write_fields'],documents:[],events:[],fields:[{id:employee,label:'Contact',kind:'text',value:null,purpose:'Emergency'}]})
  jest.mocked(saveField).mockResolvedValue(true)
  render(<PrivateDossier employee={employee}/>,{wrapper:LocalizationProvider})
  fireEvent.click(screen.getByRole('button',{name:'Open private dossier'}));const trigger=await screen.findByRole('button',{name:'New value for Contact'})
  fireEvent.click(trigger);const modal=screen.getByRole('dialog',{name:'New value for Contact'});expect(modal).toHaveAccessibleDescription(/Access is recorded/)
  fireEvent.change(within(modal).getByLabelText('New value for Contact'),{target:{value:'New contact'}});fireEvent.click(within(modal).getByRole('button',{name:'Save'}))
  await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull());expect(saveField).toHaveBeenCalledTimes(1);expect(saveField).toHaveBeenCalledWith({employee,actor,site},{field:employee,value:'New contact'})
  await waitFor(()=>expect(trigger).toHaveFocus());fireEvent.click(trigger);expect(within(screen.getByRole('dialog')).getByRole('textbox',{name:'New value for Contact'})).toHaveValue('')
})
