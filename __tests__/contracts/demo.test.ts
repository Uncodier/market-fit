import { demoContracts, demoPage } from '@/app/contracts/demo'
import { draftSchema, scopeSchema } from '@/app/contracts/model'
import { getHelpScreen } from '@/app/components/screen-assistant/screen-faqs'
import { getNavKeyForPath } from '@/lib/auth/screen-access'
import { previewOutput } from '@/app/contracts/preview-output'

test.each([
  ['demo-saas-en-123','sub-saas-1','USD',799],
  ['demo-habituall','sub-hab-1','MXN',1490],
  ['demo-ecom-es-456','sub-ecom-1','EUR',19],
] as const)('uses only the selected workspace subscription and local history: %s', async (site,id,currency,amount) => {
  const rows = await demoContracts(site)
  expect(rows.length).toBeGreaterThanOrEqual(3)
  expect(rows.every(row => row.id.startsWith(site))).toBe(true)
  const membership = rows.find(row => row.subscription_id === id)!
  expect(membership.terms).toEqual({currency,amount})
  if (currency === 'EUR') {
    expect(membership.status).toBe('waiting')
    expect(membership.invoices).toBeUndefined()
  } else {
    expect(membership.invoices?.map(row=>row.amountDue)).toEqual([amount,0])
  }
  if (currency === 'USD') expect(rows.find(row=>row.quotation_id === 'quote-saas-3')).toMatchObject({
    terms:{amount:2500,currency:'USD'},subscription_id:null,
  })
  const nda = demoPage(rows,{ q:'CONFIDENTIALITY',sort:'updated_at',page:1,status:'signed' })
  expect(nda.count).toBe(1)
  expect(nda.rows[0]).toMatchObject({ terms:null,subscription_id:null,quotation_id:null })
})

test('cannot resolve an unknown demo or submit a fake payment state', async () => {
  expect(await demoContracts('demo-unknown')).toEqual([])
  expect(await demoContracts('not-a-demo')).toEqual([])
  expect(scopeSchema.safeParse({ site:'demo-habituall',actor:'me' }).success).toBe(false)
  const id = '00000000-0000-4000-8000-000000000012'
  const draft = { id:null,revision:0,title:'Draft',body:'',recipients:[],status:'draft',renewal:null,lead_id:id,
    deal_id:null,quotation_id:null,subscription_id:null }
  expect(draftSchema.safeParse(draft).success).toBe(true)
  for (const extra of [{status:'signed'},{terms:{amount:2}},{id,revision:1,status:'review',recipients:['Me'],body:'{{term}}'},
    {subscription_id:id,quotation_id:id}]) expect(draftSchema.safeParse({...draft,...extra}).success).toBe(false)
})

test('Sales and HR have distinct route access and Help keys', () => {
  for (const [path,key] of [['/contracts','salesContracts'],['/contracts/new','salesContracts'],['/hr/contracts','contracts']]) {
    expect(getNavKeyForPath(path,new URLSearchParams())).toBe(key)
    expect(getHelpScreen(path,new URLSearchParams())?.key).toBe(key)
  }
})

test('internal export preserves literal clause text and excludes contact lists and financial history', async () => {
  const [row] = await demoContracts('demo-habituall')
  const output = previewOutput({...row,body:'**Literal** {{term}} [ref](internal)'})
  expect(output.metadata).toContain('**Literal** {{term}} [ref](internal)')
  expect(output.metadata[0]).toContain('Not signed')
  expect(output.metadata).toContain(row.customer)
  expect(JSON.stringify(output)).not.toContain(row.recipients[1])
  expect(JSON.stringify(output)).not.toContain(row.sampleEmployee!.id)
  if (row.sampleLead?.email) expect(JSON.stringify(output)).not.toContain(row.sampleLead.email)
  expect(JSON.stringify(output)).not.toContain(row.invoices![0].id)
})