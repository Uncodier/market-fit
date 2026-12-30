'use client'

import { useState } from 'react'
import { TopBarPrimaryActions } from '@/app/components/navigation/topbar-primary-actions'
import { Button } from '@/app/components/ui/button'
import { Eye, Pencil, RotateCcw, Send } from '@/app/components/ui/icons'
import { Tabs, TabsContent } from '@/app/components/ui/tabs'
import { SubscriptionInvoicesTable } from '@/app/subscriptions/components/SubscriptionInvoicesTable'
import { SubscriptionPaymentsTable } from '@/app/subscriptions/components/SubscriptionPaymentsTable'
import { amount, reviewIssues, type ContractDetail, type Source } from './model'
import { ContractIdentity, ContractToolbar } from './detail-header'
import { ContractAbout, ContractOverview } from './about-panel'
import { ContractEditor } from './editor'
import { contractSettings, saveContract } from './actions'
import { PrepareForm } from './signing/prepare-form'
import { Monitor } from './signing/monitor'
import { manage } from './signing/manage'
import { Read } from './workspace'
import { ContractDocument } from './document'
import { Recipients } from './recipients'

type Props={source:Source;row:ContractDetail;refresh:()=>void;openReview?:(revision:number)=>void;reviewRevision?:number}

export function ContractDetailView({ source, row, refresh, openReview, reviewRevision }: Props) {
  const canSend=!row.progress && (row.status==='draft' || row.status==='review')
  const canReview=source.demo ? canSend : row.status==='review'
  const [activeTab, setActiveTab] = useState(canReview && reviewRevision===row.revision?'signing':'overview')
  const [edit,setEdit] = useState<'draft'|'send' | undefined>(
    !source.demo && canSend && row.status==='draft' && reviewRevision===row.revision ? 'send' : undefined)
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const sendLabel=busy && row.status==='draft'?'Preparing…':'Send contract'
  const showReview=openReview ?? refresh
  if (edit && !source.demo && row.status === 'draft') return <ContractEditor source={source} row={row} refresh={refresh} openReview={showReview} sending={edit==='send'}/>
  async function transition(status:'draft'|'review') {
    if (source.demo || busy || row.status===status) return
    const { id,revision,title,body,recipients,renewal,lead_id,deal_id,quotation_id,subscription_id,paper_size,signing_layout } = row
    setBusy(true);setError('')
    try {
      const result = await saveContract(source,{ id,revision,title,body,recipients,renewal,lead_id,deal_id,quotation_id,subscription_id,paper_size,signing_layout,status })
      if (!result.data) setError(result.error || 'Unable to update the contract.')
      else if (status==='review') showReview(result.data.revision)
      else refresh()
    } catch { setError('Update not confirmed. Reload before retrying.') } finally { setBusy(false) }
  }
  function startSend() {
    if (!canSend || busy) return
    if (source.demo || row.status==='review') return setActiveTab('signing')
    if (reviewIssues(row).length) return setEdit('send')
    void transition('review')
  }
  return <Tabs value={activeTab} onValueChange={setActiveTab} className="min-w-0 flex-1">
    {canSend && activeTab!=='signing' && <TopBarPrimaryActions>
      <Button size="sm" className="h-9 gap-2" disabled={busy} onClick={startSend} aria-label={sendLabel}
        title="Open Review & send. No emails are sent until you confirm.">
        <Send className="size-4 shrink-0" aria-hidden/><span className="hidden sm:inline">{sendLabel}</span>
      </Button>
    </TopBarPrimaryActions>}
    <ContractToolbar row={row} active={activeTab} onChange={setActiveTab} canReview={canReview}/>
    <div className="px-4 py-5 lg:px-8">
      <ContractIdentity row={row}>
        {!row.progress && <Button variant="ghost" size="sm" className="h-8" asChild>
          <a href={`/sign?preview=${encodeURIComponent(row.id)}&revision=${row.revision}`} target="_blank" rel="noopener noreferrer" title="Open recipient preview in a new tab">
            <Eye className="mr-1.5 size-3.5"/>Recipient preview
          </a>
        </Button>}
        {!source.demo && row.status === 'draft' && <Button variant="ghost" size="sm" className="h-8" disabled={busy} onClick={() => setEdit('draft')}>
          <Pencil className="mr-1.5 size-3.5"/>Edit draft
        </Button>}
        {!source.demo && row.status === 'review' && !['sent','waiting','signed'].includes(row.progress?.state || '') &&
          <Button variant="ghost" size="sm" className="h-8" disabled={busy} onClick={()=>transition('draft')}>
            <RotateCcw className="mr-1.5 size-3.5"/>Return to draft
          </Button>}
      </ContractIdentity>
      {error && <p role="alert">{error}</p>}
      <div className="mt-5 flex flex-col border-t border-border/50 lg:flex-row">
        <div className="w-full min-w-0 pt-5 lg:flex-1 lg:pr-8">
          <TabsContent value="overview" className="mt-0"><ContractOverview row={row} source={source}/></TabsContent>
          <TabsContent value="document" className="mt-0"><ContractDocument row={row} source={source} refresh={refresh}/></TabsContent>
          {canReview && <TabsContent value="signing" className="mt-0">
            {source.demo ? <PrepareForm source={source} row={row} refresh={refresh} policy={{expiration:14,ordered:true,collection:false}}/> :
              !row.progress ? <Read load={()=>contractSettings(source)}>{policy=><PrepareForm source={source} row={row} refresh={refresh} policy={policy}/>}</Read> :
              <Read load={()=>manage(source,{id:row.id,revision:row.revision,op:'status'})}>
                {data=>data.envelope ? <Monitor source={source} row={row} envelope={data.envelope} refresh={refresh}/> : 'Signing information unavailable.'}
              </Read>}
          </TabsContent>}
          <TabsContent value="recipients" className="mt-0 text-sm">
            <Recipients source={source} row={row}/>
          </TabsContent>
          {row.terms && <TabsContent value="billing" className="mt-0 space-y-4 text-sm">
            <p>{row.subscription_id ? 'Linked subscription history, not charges from this agreement.' : 'Quoted total, not an invoice.'} {amount(row.terms)}</p>
            {row.invoices && <><SubscriptionInvoicesTable invoices={row.invoices} readOnly={source.demo}/>
              <SubscriptionPaymentsTable invoices={row.invoices} readOnly={source.demo}/></>}
          </TabsContent>}
        </div>
        <ContractAbout row={row}/>
      </div>
    </div>
  </Tabs>
}