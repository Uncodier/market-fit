'use client'
import { useState } from 'react'
import { usePayrollText } from './workspace'
import { PayrollActionDialog } from './action-dialog'
import { FinanceStatementCard } from '@/app/finance/components/statement-card'
import { createClient } from '@/lib/supabase/client'

export function CutoffControl({id,siteId,enabled=false,readOnly=false,reload}:{id?:string;siteId:string;enabled?:boolean;readOnly?:boolean;reload?:()=>Promise<unknown>}) {
  const { p } = usePayrollText()
  const [note, setNote] = useState('')
  async function configure() {
    if (readOnly) return
    const {error} = await createClient().rpc('payroll_configure_cutoff',{p_site:siteId,p_enabled:!enabled})
    if (error) throw error
    await reload?.()
    setNote(p(enabled ? 'cutoffOff' : 'cutoffSaved'))
  }
  return <FinanceStatementCard id={id} title={p('cutoff')} description={p('cutoffHint')} contentClassName="space-y-4 p-4 sm:px-6">
    <PayrollActionDialog disabled={readOnly} title={p(enabled ? 'disable' : 'authorize')} description={p('cutoffHint')} failure={p('cutoffError')} submit={configure} />
    {note && <p role="status" className="text-sm">{note}</p>}</FinanceStatementCard>
}
