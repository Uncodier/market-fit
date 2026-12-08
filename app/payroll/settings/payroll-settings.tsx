'use client'
import { PayrollPanelSkeleton } from '../skeletons'

import { useState } from 'react'
import useSWR from 'swr'
import { Button } from '@/app/components/ui/button'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { Configuration, type Context } from '../configuration'
import { ContractTemplates } from '../templates'
import { CutoffControl } from '../cutoff-control'
import { loadPayroll } from '../actions'
import { demoPayrollSetup } from '../demo-runs'
import { usePayrollText } from '../workspace'

function Settings({ context }: { context: Context }) {
  const { p } = usePayrollText()
  const [offset, page] = useState(0)
  const result = useSWR(context.demo ? null : ['payroll-configuration', context.actor, context.site, offset], () => loadPayroll(context, offset), { keepPreviousData: false })
  const data = context.demo ? demoPayrollSetup(context.demo) : result.data
  if (result.error) return <p role="alert">{p('loadError')}</p>
  if (!data) return <PayrollPanelSkeleton view="settings" label={p('loading')}/>
  return <>{context.demo && <p className="text-sm">{p('demoNotice')}</p>}<Configuration context={context} data={data} reload={result.mutate} />
    {(offset > 0 || data.employees.length === 50) && <div className="flex gap-2"><Button variant="outline" disabled={!offset} onClick={() => page(offset - 50)}>{p('previousEmployees')}</Button><Button variant="outline" disabled={data.employees.length !== 50} onClick={() => page(offset + 50)}>{p('moreEmployees')}</Button></div>}
    {data.calendar && <><ContractTemplates context={context} data={data} reload={result.mutate} /><CutoffControl siteId={context.site} readOnly={!!context.demo} /></>}
  </>
}
export function PayrollSettings({ context }: { context: Context }) {
  const { p } = usePayrollText()
  return <section className="mx-auto grid w-full min-w-0 max-w-[1400px] gap-6 p-4 md:p-6 md:px-8">
    <header><h1 className="text-2xl font-semibold tracking-tight">{p('settingsTitle')}</h1><p className="text-sm text-muted-foreground">{p('scope')}</p></header>
    <nav aria-label={p('title')} className="flex flex-wrap gap-2">
      <Button asChild size="sm" variant="outline"><NavigationLink href="/payroll">{p('runs')}</NavigationLink></Button>
      <Button asChild size="sm" variant="outline"><NavigationLink href="/payroll/accounting">{p('accountingTitle')}</NavigationLink></Button>
    </nav>
    <Settings context={context} />
  </section>
}
