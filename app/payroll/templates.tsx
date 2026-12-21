'use client'

import { useState } from 'react'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/client'
import type { setup } from '@/lib/payroll/contracts'
import { FinanceStatementCard } from '@/app/finance/components/statement-card'
import { TermsTable } from './settings/terms-table'
import { TemplateSchedule, TemplateSelect } from './settings/contract-source'
import { Button } from '@/app/components/ui/button'
import { EmptyCard } from '@/app/components/ui/empty-card'
import { FileText } from '@/app/components/ui/icons'
import { usePayrollText } from './workspace'
import { PayrollActionDialog } from './action-dialog'
import { PayrollRowsSkeleton } from './skeletons'
import { demoTemplates } from './demo-runs'
import { Field, type Context } from './configuration'
import { assignContractTemplate, templatePageSize, useContractTemplates } from './template-access'

const selectClass = 'mt-1 block h-10 w-full rounded-md border bg-background px-3 text-sm'

export function ContractTemplates({ id, context, data, reload }: {
  id?: string; context: Context; data: z.infer<typeof setup>; reload: () => Promise<unknown>
}) {
  const { p } = usePayrollText()
  const [page, setPage] = useState(0), [note, setNote] = useState('')
  const list = useContractTemplates(context, page)

  const templates = context.demo ? demoTemplates : list.data

  async function submit(f: FormData, operation: 'publish' | 'assign') {
    if (context.demo) return
    setNote('')
    if (operation === 'publish') {
      const result = await createClient().rpc('payroll_template_save',{p_site:context.site,p_contract:f.get('contract'),p_label:f.get('label')})
      if (result.error || !z.string().uuid().safeParse(result.data).success) throw new Error('Unavailable')
    } else await assignContractTemplate(context, f.get('employee'), f)
    await Promise.all([list.mutate(),reload()]); setNote(p(operation === 'publish' ? 'templateSaved' : 'assigned'))
  }

  return <FinanceStatementCard id={id} title={p('templates')} description={p('templateHint')} action={
      <PayrollActionDialog disabled={!!context.demo} title={p('publishTemplate')} description={p('templateHint')} failure={p('templateError')} submit={f => submit(f,'publish')}>
        <label>{p('sourceAssignment')}<select required name="contract" defaultValue="" className={selectClass}>
          <option value="">{p('chooseTerms')}</option>
          {data.employees.flatMap(e => e.assignments.map(a => <option key={a.id} value={a.id}>{e.name} · {a.contract_type} · {a.starts}</option>))}
        </select></label>
        <Field name="label" label={p('templateName')}/>
      </PayrollActionDialog>}>
      {list.error ? <p className="p-6 text-sm text-destructive" role="alert">{p('templatesError')}</p> : !templates ? <PayrollRowsSkeleton label={p('loading')}/> : <>
        {templates.length ? <TermsTable title={p('templates')} columns={['template','termsType','basis','frequency','rules'].map(key=>p(key))}
          rows={templates.map(t=>({key:t.id,cells:[<strong key="label" className="font-medium">{t.label}</strong>,t.contract_type,
            <div key="basis">{p(t.basis)}<p className="text-muted-foreground">{p(`rateUnit.${t.rate_unit}`)}</p></div>,
            <TemplateSchedule key="schedule" template={t} />,
            <div key="terms" className="space-y-1 tabular-nums">{t.basis === 'fixed' ?
              <p>{p('fixedPercentages',{withholding:t.withholding_pct,contribution:t.contribution_pct})}</p> : <>
              <p>{p('ordinaryRule',{daily:t.daily ?? '—',weekly:t.weekly ?? '—'})}</p>
              <p className="text-muted-foreground">{p('templateTerms',{multiplier:t.multiplier,daily:t.daily_cap ?? '—',weekly:t.weekly_cap ?? '—',withholding:t.withholding_pct,contribution:t.contribution_pct})}</p>
            </>}</div>]}))} /> : page > 0 ?
          <p role="status" className="p-6 text-sm text-muted-foreground">{p('noTemplates')}</p> :
          <EmptyCard icon={<FileText />} title={p('noPublishedTemplates')} description={p('noPublishedTemplatesHint')} showShadow={false} contentClassName="min-h-48 py-6" />}
        <div className="flex flex-wrap items-center gap-2 border-t bg-muted/5 px-4 py-3 sm:px-6">
          <Button type="button" variant="outline" disabled={!page} onClick={()=>setPage(n=>n-1)}>{p('previousTemplates')}</Button>
          <Button type="button" variant="outline" disabled={templates.length!==templatePageSize} onClick={()=>setPage(n=>n+1)}>{p('nextTemplates')}</Button>
        {templates.length > 0 && <PayrollActionDialog disabled={!!context.demo} wide title={p('assignTemplate')} description={p('templateHint')} failure={p('templateError')} submit={f=>submit(f,'assign')}>
          <TemplateSelect templates={templates} chooseFirst />
          <label>{p('employee')}<select name="employee" required defaultValue="" className={selectClass}>
            <option value="">{p('chooseEmployee')}</option>
            {data.employees.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select></label>
          <Field name="starts" label={p('startDate')} type="date"/><Field name="ends" label={p('endDate')} type="date" optional/>
          <Field name="rate" label={p('templateRate')} type="number" min={0.0001} max={1e7} step="0.0001"/>
          <Field name="reason" label={p('assignmentReason')}/>
        </PayrollActionDialog>}</div>
      </>}
      {note && <p role="status" className="px-6 py-3 text-sm">{note}</p>}
  </FinanceStatementCard>
}
