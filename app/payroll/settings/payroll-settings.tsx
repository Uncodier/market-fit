'use client'
import { PayrollPanelSkeleton } from '../skeletons'

import { useState } from 'react'
import useSWR from 'swr'
import { Button } from '@/app/components/ui/button'
import { LedgerSettings } from './ledger-settings'
import { SettingsContentLayout } from '@/app/settings/settings-content-layout'
import type { Context } from '../configuration'
import { ContractTemplates } from '../templates'
import { CutoffControl } from '../cutoff-control'
import { loadPayroll } from '../actions'
import { demoPayrollSetup } from '../demo-runs'
import { usePayrollText } from '../workspace'

export function PayrollSettings({ context, showLedger = false, ledgerFirst = false }: {
  context: Context; showLedger?: boolean; ledgerFirst?: boolean
}) {
  const { p } = usePayrollText()
  const [offset, page] = useState(0)
  const [ledgerReady, setLedgerReady] = useState(false)
  const result = useSWR(context.demo ? null : ['payroll-configuration', context.actor, context.site, offset], () => loadPayroll(context, offset), { keepPreviousData: false })
  const data = context.demo ? demoPayrollSetup(context.demo) : result.data
  const payrollSections = !result.error && data?.calendar ? [
    { id: 'payroll-contract-templates', title: p('templates') },
    { id: 'payroll-cutoff', title: p('cutoff') },
  ] : []
  const ledgerSections = showLedger && ledgerReady ? [
    { id: 'payroll-account-mapping', title: p('mapping') },
    { id: 'payroll-period-lock', title: p('lock') },
  ] : []
  const sections = ledgerFirst ? [...ledgerSections, ...payrollSections] : [...payrollSections, ...ledgerSections]
  const ledger = showLedger && <LedgerSettings context={context} onReady={setLedgerReady} />
  return <SettingsContentLayout sections={sections} wide><section className="grid min-w-0 gap-6">
    <header><h1 className="text-2xl font-semibold tracking-tight">{p('settingsTitle')}</h1><p className="text-sm text-muted-foreground">{p('scope')}</p></header>
    {ledgerFirst && ledger}
    {result.error ? <p role="alert">{p('loadError')}</p> : !data ? <PayrollPanelSkeleton view="settings" label={p('loading')}/> : !data.calendar ? <p role="alert">{p('setupHint')}</p> : <>
      <ContractTemplates id="payroll-contract-templates" context={context} data={data} reload={result.mutate} />
      {(offset > 0 || data.employees.length === 50) && <div className="flex gap-2"><Button variant="outline" disabled={!offset} onClick={() => page(offset - 50)}>{p('previousEmployees')}</Button><Button variant="outline" disabled={data.employees.length !== 50} onClick={() => page(offset + 50)}>{p('moreEmployees')}</Button></div>}
      <CutoffControl id="payroll-cutoff" siteId={context.site} enabled={data.automaticDrafts} readOnly={!!context.demo} reload={result.mutate} />
    </>}
    {!ledgerFirst && ledger}
  </section></SettingsContentLayout>
}
