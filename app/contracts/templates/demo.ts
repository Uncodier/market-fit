import { isKnownDemoSite } from '@/lib/demo-data/registry'
import { isoDaysAgo } from '@/lib/demo-data/factories'
import { initialParties } from '../signing/schema'
import { pin } from '../author/composition'
import type { Item, Kind, Listing, Snapshot } from '../author/schema'

export function samples(site:string):Item[] {
  if (!isKnownDemoSite(site)) return []
  const saas=site==='demo-saas-en-123'
  const title=saas?'Software services agreement':site==='demo-ecom-es-456'?'Membership renewal agreement':'Coworking membership agreement'
  const terms=saas?'Software access and technical support':site==='demo-ecom-es-456'?'Store membership benefits':'Shared workspace and meeting room access'
  const layout=initialParties(['','']).map(({role,fields})=>({role,fields}))
  const notice:Item={id:`${site}-notice`,kind:'clause',title:'Written notice',revision:5,status:'approved',updated_at:isoDaysAgo(1),
    body:'Either party may terminate by giving {{notice_days}} days of written notice. Notice must be acknowledged in writing.'}
  const scope:Item={id:`${site}-scope`,kind:'clause',title:'Scope changes',revision:2,status:'approved',updated_at:isoDaysAgo(7),
    body:'Both parties must approve scope changes in writing.'}
  const dispute:Item={id:`${site}-dispute`,kind:'clause',title:'Dispute resolution',revision:2,status:'approved',updated_at:isoDaysAgo(6),
    body:'The parties will first seek to resolve disputes through good faith negotiations.'}
  return [
    {id:`${site}-terms`,kind:'template',title,status:'approved',revision:2,updated_at:isoDaysAgo(1),paper_size:saas?'Letter':'A4',signing_layout:layout,
      clauses:[pin({...notice,revision:2,body:notice.body.split('. ')[0]+'.'}),pin(scope,false)],
      body:`This agreement is between {{company.name}} and {{lead.name}}.\n\n1. Scope\n${terms} under the {{subscription.name}} plan.\n\n2. Term\nThe term begins on {{contract.start_date}}. Both parties must agree to any extension in writing.`},
    {id:`${site}-privacy`,kind:'template',title:'Mutual confidentiality agreement',revision:3,status:'approved',updated_at:isoDaysAgo(3),paper_size:'Letter',signing_layout:layout,
      clauses:[pin(dispute)],
      body:'Each party will keep the information exchanged for {{deal.name}} confidential.\n\nThe obligation lasts for one year from {{contract.start_date}}.'},
    {id:`${site}-proposal`,kind:'template',title:'Project statement of work',revision:1,status:'draft',updated_at:isoDaysAgo(4),paper_size:'Legal',
      clauses:[pin(scope),{...pin(dispute,false),custom:'The project managers will meet before escalating a dispute.'}],
      body:'Project contact: {{employee.name}}\n\nDeliverables\n{{quotation.items}}\n\nAcceptance criteria\n{{criteria}}'},
    notice,
    {id:`${site}-change`,kind:'clause',title:'Changes to scope',revision:1,status:'draft',updated_at:isoDaysAgo(6),
      body:'Changes to scope require written agreement by both parties.'},
    scope,dispute,
  ]
}

export function sampleListing(site:string,kind:Kind,search:string):Listing {
  return {rows:samples(site).filter(item=>item.kind===kind && item.title.toLowerCase().includes(search.trim().toLowerCase())),more:false}
}

export function sampleHistory(item:Item):Snapshot[] {
  if (item.revision===1) return [item]
  const draft:Snapshot={...item,revision:item.revision-1,status:'draft',updated_at:isoDaysAgo(8)}
  if (item.id.endsWith('-notice')) {
    const previous={...draft,body:item.body.split('. ')[0]+'.'}
    return [item,draft,{...previous,revision:3,updated_at:isoDaysAgo(9)},
      {...previous,revision:2,status:'approved',updated_at:isoDaysAgo(10)},{...previous,revision:1,updated_at:isoDaysAgo(12)}]
  }
  if (item.id.endsWith('-privacy')) return [item,draft,{
    ...draft,revision:1,updated_at:isoDaysAgo(12),paper_size:'A4',title:'Confidentiality agreement',
    body:item.body.split('\n\n')[0],signing_layout:[],clauses:[],
  }]
  return [item,draft]
}