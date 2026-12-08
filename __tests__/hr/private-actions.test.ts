/** @jest-environment node */
import { attachPdf, defineField, openDossier, saveField } from '@/app/hr/dossier/actions'
import { GET } from '@/app/hr/dossier/[employeeId]/documents/[documentId]/route'
import { createClient } from '@/lib/supabase/server'

jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))
let mockDemoCookie = ''
jest.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:mockDemoCookie})})}))
const rpc = jest.fn(), getUser = jest.fn()
const scope = { site:'00000000-0000-4000-8000-000000000001', actor:'00000000-0000-4000-8000-000000000002', employee:'00000000-0000-4000-8000-000000000003' }
const documentId = '00000000-0000-4000-8000-000000000004'
const download = (doc = documentId) => GET(new Request(`http://localhost/doc?site=${scope.site}`), { params:Promise.resolve({ employeeId:scope.employee,documentId:doc }) })
beforeEach(() => {
  mockDemoCookie = ''
  jest.clearAllMocks(); (createClient as jest.Mock).mockResolvedValue({ auth:{ getUser },rpc })
  getUser.mockResolvedValue({ data:{ user:{ id:scope.actor } },error:null }); rpc.mockResolvedValue({data:null,error:null})
})
it('blocks direct private reads, downloads and edits before creating a client in demo sessions',async()=>{
  mockDemoCookie='demo-saas-en-123'
  expect(await openDossier(scope)).toBeNull()
  expect(await saveField(scope,{field:documentId,value:'test'})).toBe(false)
  expect((await download()).status).toBe(403)
  expect(createClient).not.toHaveBeenCalled()
})
it('checks expected actor, rejects invalid identity and document uploads without forwarding', async () => {
  expect(await openDossier({ ...scope, actor:documentId })).toBeNull()
  expect(await defineField({ ...scope, site:'not-a-site' }, { label:'Title',kind:'text',purpose:'Reminder' })).toBe(false)
  expect(await saveField(scope,{ field:documentId,value:{ not:'scalar' } })).toBe(false)
  const form = new FormData(); form.set('label','Document'); form.set('kind','contract'); form.set('from',''); form.set('until','')
  form.set('file',new File(['not a pdf but at least 16 bytes'],'a.pdf',{type:'application/pdf'})); expect(await attachPdf(scope,form)).toBe(false)
  expect(createClient).toHaveBeenCalledWith(true); expect(rpc).not.toHaveBeenCalled()
})
it('renders only headers and authorized bytes on attachment download; no public URL or cache', async () => {
  expect((await download('bad')).status).toBe(400); expect(createClient).not.toHaveBeenCalled()
  getUser.mockResolvedValueOnce({ data:{user:null},error:null }); expect((await download()).status).toBe(401); expect(rpc).not.toHaveBeenCalled()
  rpc.mockResolvedValueOnce({ data:null,error:{message:'Sensitive diagnostic'} }); const denied = await download()
  expect(denied.status).toBe(404); expect(await denied.text()).toBe(''); expect(denied.headers.get('cache-control')).toContain('no-store')
  const pdf = '%PDF-1.7\nbytes\n%%EOF'; rpc.mockResolvedValueOnce({ data:Buffer.from(pdf).toString('base64'),error:null })
  const res = await download(); expect(res.status).toBe(200); expect(await res.text()).toBe(pdf)
  expect(res.headers.get('Content-Disposition')).toMatch(/^attachment;/); expect(res.headers.get('Cache-Control')).toBe('private, no-store')
  expect(rpc).toHaveBeenCalledWith('hr_download_pdf',{p_site:scope.site,p_employee:scope.employee,p_document:documentId})
})
