'use client'
import { PayrollPanelSkeleton } from '../skeletons'

import { useState } from 'react'
import useSWR from 'swr'
import { Button } from '@/app/components/ui/button'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { SettingsContentLayout } from '@/app/settings/settings-content-layout'
import { Configuration, type Context } from '../configuration'
import { ContractTemplates } from '../templates'
import { CutoffControl } from '../cutoff-control'
import { loadPayroll } from '../actions'
import { demoPayrollSetup } from '../demo-runs'
import { usePayrollText } from '../workspace'

export function PayrollSettings({ context }: { context: Context }) {
  const { p } = usePayrollText()
  const [offset, page] = useState(0)
  const result = useSWR(context.demo ? null : ['payroll-configuration', context.actor, context.site, offset], () => loadPayroll(context, offset), { keepPreviousData: false })
  const data = context.demo ? demoPayrollSetup(context.demo) : result.data
  const ready = !result.error && data
  const sections = ready ? [
    { id: 'payroll-configuration', title: p('config') },
    ...(data.calendar ? [
      { id: 'payroll-contract-templates', title: p('templates') },
      { id: 'payroll-cutoff', title: p('cutoff') },
    ] : []),
  ] : []
  return <SettingsContentLayout sections={sections} wide><section className="grid min-w-0 gap-6">
    <header><h1 className="text-2xl font-semibold tracking-tight">{p('settingsTitle')}</h1><p className="text-sm text-muted-foreground">{p('scope')}</p></header>
    <nav aria-label={p('title')} className="flex flex-wrap gap-2">
      <Button asChild size="sm" variant="outline"><NavigationLink href="/payroll">{p('runs')}</NavigationLink></Button>
      <Button asChild size="sm" variant="outline"><NavigationLink href="/payroll/accounting">{p('accountingTitle')}</NavigationLink></Button>
    </nav>
    {result.error ? <p role="alert">{p('loadError')}</p> : !data ? <PayrollPanelSkeleton view="settings" label={p('loading')}/> : <>
      <Configuration id="payroll-configuration" context={context} data={data} reload={result.mutate} />
      {(offset > 0 || data.employees.length === 50) && <div className="flex gap-2"><Button variant="outline" disabled={!offset} onClick={() => page(offset - 50)}>{p('previousEmployees')}</Button><Button variant="outline" disabled={data.employees.length !== 50} onClick={() => page(offset + 50)}>{p('moreEmployees')}</Button></div>}
      {data.calendar && <><ContractTemplates id="payroll-contract-templates" context={context} data={data} reload={result.mutate} /><CutoffControl id="payroll-cutoff" siteId={context.site} readOnly={!!context.demo} /></>}
    </>}
  </section></SettingsContentLayout>
}
