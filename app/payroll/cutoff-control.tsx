'use client'
import { useState } from 'react'
import { usePayrollText } from './workspace'
import { PayrollActionDialog } from './action-dialog'
import { FinanceStatementCard } from '@/app/finance/components/statement-card'
import { Input } from '@/app/components/ui/input'
import { createClient } from '@/lib/supabase/client'

export function CutoffControl({id,siteId,readOnly=false}:{id?:string;siteId:string;readOnly?:boolean}) {
  const { p } = usePayrollText()
  const [note, setNote] = useState('')
  async function configure(date: string | null) {
    if (readOnly) return
    const {error} = await createClient().rpc('payroll_configure_cutoff',{p_site:siteId,p_first:date,p_enabled:date !== null})
    if (error) throw error
    setNote(p(date === null ? 'cutoffOff' : 'cutoffSaved'))
  }
  return <FinanceStatementCard id={id} title={p('cutoff')} description={p('cutoffHint')} contentClassName="space-y-4 p-4 sm:px-6">
    <div className="flex flex-wrap gap-3"><PayrollActionDialog disabled={readOnly} title={p('authorize')} description={p('cutoffHint')} failure={p('cutoffError')} submit={data => configure(String(data.get('date')))}>
      <label>{p('firstWeek')}<Input name="date" type="date" required/></label>
    </PayrollActionDialog><PayrollActionDialog disabled={readOnly} title={p('disable')} description={p('cutoffHint')} failure={p('cutoffError')} submit={() => configure(null)}><p>{p('cutoff')}</p></PayrollActionDialog></div>
    {note && <p role="status" className="text-sm">{note}</p>}</FinanceStatementCard>
}
