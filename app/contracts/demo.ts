import { getDemoWorkspaceQuotation } from '@/app/quotations/demo-workspace-quotations'
import { getDemoSubscriptionDetail } from '@/app/subscriptions/demo-subscriptions'
import { isKnownDemoSite } from '@/lib/demo-data/registry'
import { getWorkforceDemo } from '@/lib/demo-data/workforce'
import { isoDaysAgo, isoDaysFromNow } from '@/lib/demo-data/factories'
import { pageSize, type ContractDetail, type Filters } from './model'

export async function demoContracts(site: string): Promise<ContractDetail[]> {
  if (!isKnownDemoSite(site)) return []
  const saas = site === 'demo-saas-en-123'
  const ecommerce = site === 'demo-ecom-es-456'
  const subscriptionId = saas ? 'sub-saas-1' : ecommerce ? 'sub-ecom-1' : 'sub-hab-1'
  const linked = await getDemoSubscriptionDetail(site, subscriptionId)
  const workforce=getWorkforceDemo(site)
  if (!linked || !workforce) return []
  const employee=workforce.employees[1]
  const { subscription, invoices } = linked
  const start = isoDaysAgo(12)
  const nda: ContractDetail = {
    id: `${site}-nda`, title: 'Mutual confidentiality agreement', status: 'signed', customer: subscription.lead.name,
    lead_id: subscription.lead.id, quotation_id: null, subscription_id: null, deal_id: null, terms: null,
    created_at: start, updated_at: isoDaysAgo(5), renewal: null, revision: 1, recipients: [subscription.lead.name,employee.name],
    sampleEmployee:{position:2,id:employee.id,display_name:employee.name,job_title:employee.title,department:employee.department,
      employee_number:employee.number,employment_active:employee.active,
      branch_name:workforce.branches.find(b=>b.id===employee.branchId)?.name ?? null,
      manager_name:workforce.employees.find(e=>e.id===employee.managerId)?.name ?? null},
    paper_size:saas ? 'Letter' : 'A4', sampleLead:subscription.lead,
    signedCount: 2, body: 'Both parties agree to keep the proposed project and its supporting documents confidential for one year.',
    versions: [{ revision: 1, created_at: start, status: 'Signed' }],
  }
  const draft: ContractDetail = { ...nda, id: `${site}-draft`, title: 'New services proposal', status: 'draft',
    signing_layout:site==='demo-habituall' ? [
      {role:'signer',fields:[
        {type:'signature',page:1,x:10,y:12,width:42,height:8},
        {type:'initials',page:1,x:55,y:12,width:14,height:8},
        {type:'date',page:1,x:72,y:12,width:18,height:8},
      ]},
      {role:'signer',fields:[{type:'signature',page:1,x:10,y:26,width:42,height:8}]},
    ] : undefined,
    body: site==='demo-habituall' ? [
      'Workspace services agreement',
      '1. Workspace access',
      'The membership includes a shared desk, Wi-Fi and access to common areas during opening hours. Meeting rooms can be booked separately, subject to availability.',
      '2. Membership term',
      'Access begins on the agreed start date and continues monthly. Either party may end the membership by giving 30 days of written notice.',
      '3. Use of the space',
      'Members are responsible for their guests and must follow the house rules. Access credentials are personal and cannot be shared.',
    ].join('\n') : 'Services agreement\n\nScope: {{scope}}\nTerm: {{term}}', signedCount: 0,
    versions: [{ revision: 1, created_at: start, status: 'Draft' }] }
  const membership: ContractDetail = { ...nda, id: `${site}-membership`, title: `${subscription.catalog_item.name} renewal`,
    subscription_id: subscription.id, terms: { amount: subscription.amount, currency: invoices[0].currency },
    status: ecommerce ? 'waiting' : 'signed', signedCount: ecommerce ? 1 : 2, revision: 2,
    updated_at: isoDaysAgo(1), renewal: isoDaysFromNow(21).slice(0,10),
    body: 'Membership renews monthly on the agreed schedule. Both representatives must sign before renewal.',
    versions: [{ revision: 2, created_at: isoDaysAgo(1), status: ecommerce ? 'Awaiting countersignature' : 'Signed' }, ...draft.versions],
    invoices: ecommerce ? undefined : invoices }
  const rows = [membership, nda, draft]
  if (saas) {
    const quote = await getDemoWorkspaceQuotation(site,'quote-saas-3')
    if (quote && quote.lead_id === nda.lead_id) rows.unshift({ ...nda, id: `${site}-onboarding`, title: 'Onboarding package',
      quotation_id: quote.id, updated_at: isoDaysAgo(2), terms: { amount: Number(quote.total), currency: quote.currency },
      body: 'One-time onboarding services under the accepted quotation. This historical agreement does not include the monthly subscription.' })
  }
  return rows
}

export function demoPage(rows: ContractDetail[], { q, page, sort, status }: Filters) {
  const filtered = rows.filter(row => (status === 'all' || row.status === status) &&
    `${row.title} ${row.customer}`.toLowerCase().includes(q.toLowerCase()))
  const key = sort === 'updated_at' ? 'updated_at' : 'created_at'
  filtered.sort((a,b) => (sort === 'oldest' ? 1 : -1) * a[key].localeCompare(b[key]) || a.id.localeCompare(b.id))
  return { rows: filtered.slice((page-1)*pageSize, page*pageSize), count: filtered.length }
}