'use client'
import { PayrollPanelSkeleton } from '../skeletons'

import { PayrollActionDialog } from '../action-dialog'
import { useState } from 'react'
import useSWR from 'swr'
import { getAllAccounts } from '@/app/accounting/chart'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { Input } from '@/app/components/ui/input'
import { usePayrollText } from '../workspace'
import { FinanceStatementCard } from '@/app/finance/components/statement-card'
import { StatementRows } from './statement-rows'
import type { Context } from '../configuration'
import { demoPayrollAccounts, demoPayrollMapping } from '../demo-accounts'
import { configurePayrollAccounts, getPayrollAccounting, lockPayrollPeriod } from '../accounting/actions'

const roles = [
  ['gross', 'grossAccount', 'expense'], ['employer', 'employerAccount', 'expense'],
  ['wages', 'wagesAccount', 'liability'], ['withholding', 'withholdingAccount', 'liability'],
  ['contribution', 'contributionAccount', 'liability'], ['cash', 'cashAccount', 'asset'],
] as const

export function LedgerSettings({ context }: { context: Context }) {
  const { p } = usePayrollText()
  const [message, setMessage] = useState('')
  const settings = useSWR(context.demo ? null : ['payroll-accounting', context.actor, context.site], () => getPayrollAccounting(context), { keepPreviousData: false })
  const chart = useSWR(!context.demo && settings.data && !settings.error ? ['payroll-chart',context.actor,context.site] : null, () => getAllAccounts(context.site), { keepPreviousData: false })
  const configuration = context.demo ? { mapping: demoPayrollMapping, lockedThrough: null } : settings.data
  const accounts = context.demo ? demoPayrollAccounts.map(a => ({...a, active: true, id: a.code})) : chart.data
  if (settings.error || chart.error) return <p role="alert">{p('accountingError')}</p>
  if (!configuration || !accounts) return <PayrollPanelSkeleton view="ledger" label={p('accountingLoading')}/>
  const { mapping, lockedThrough } = configuration

  return <>
    {context.demo && <p className="text-sm">{p('demoNotice')}</p>}
    <FinanceStatementCard title={p('mapping')} description={p('mappingHint')} action={
    <PayrollActionDialog disabled={!!context.demo} title={p('mapping')} action={p('saveMapping')} description={p('mappingHint')} failure={p('accountOperationError')} submit={async data => {
      if (context.demo) return
      await configurePayrollAccounts(context,Object.fromEntries(roles.map(([key]) => [key,data.get(key)])))
      await settings.mutate(); setMessage(p('accountsSaved'))
    }}>
      {roles.map(([key,label,type]) => <label key={`${key}:${mapping?.[key]}`} className="grid gap-1">{p(label)}
        <select required name={key} defaultValue={mapping?.[key] ?? ''} className="rounded-md border bg-background p-2">
          <option value="">{p(`${type}Choice`)}</option>
          {accounts.filter(a => a.active && a.type === type).map(a => <option key={a.id} value={a.code}>{a.code} · {a.label}</option>)}
        </select></label>)}
    </PayrollActionDialog>}>
      <StatementRows title={p('mapping')} rows={roles.map(([key, label]) => {
        const code = mapping?.[key]
        const account = code && accounts.find(a => a.code === code)
        return {label:p(label), value:code ? <><span className="font-mono">{code}</span>{account && <span className="ml-2">{account.label}</span>}</> : <span className="text-muted-foreground">{p('unmapped')}</span>}
      })}/>
      <div className="border-t bg-muted/5 px-6 py-3"><NavigationLink href="/accounting" className="text-sm underline underline-offset-4">{p('chart')}</NavigationLink></div>
    </FinanceStatementCard>
    <FinanceStatementCard title={p('lock')} description={p('lockHint')} action={
      <PayrollActionDialog disabled={!!context.demo} title={p('lock')} action={p('lockAction')} description={p('lockHint')} failure={p('accountOperationError')} submit={async data => {
        if (context.demo) return
        if (data.get('confirm') !== 'on') throw new Error('Confirmation required')
        await lockPayrollPeriod(context,data.get('through')); await settings.mutate(); setMessage(p('lockSaved'))
      }}>
      <label>{p('lockDate')}<Input type="date" name="through" required min={lockedThrough ?? undefined}/></label>
      <label><input type="checkbox" name="confirm" required/> {p('confirmLock')}</label>
      </PayrollActionDialog>}>
      <p className="px-6 py-4 text-sm font-medium tabular-nums">{lockedThrough ? p('locked',{date:lockedThrough}) : p('unlocked')}</p>
    </FinanceStatementCard>
    {message && <div role="status" className="text-sm">{message}</div>}
  </>
}
