'use client'
import { PayrollPanelSkeleton } from '../skeletons'

import { PayrollActionDialog } from '../action-dialog'
import { useState } from 'react'
import useSWR from 'swr'
import { useLocalization } from '@/app/context/LocalizationContext'
import { SettingsContentLayout } from '@/app/settings/settings-content-layout'
import { getAllAccounts } from '@/app/accounting/chart'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { Input } from '@/app/components/ui/input'
import { CardFooter } from '@/app/components/ui/card'
import { Button } from '@/app/components/ui/button'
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
  const { t } = useLocalization()
  const { p } = usePayrollText()
  const [message, setMessage] = useState('')
  const [edits, setEdits] = useState<Partial<Record<typeof roles[number][0], string>>>({})
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const settings = useSWR(context.demo ? null : ['payroll-accounting', context.actor, context.site], () => getPayrollAccounting(context), { keepPreviousData: false })
  const chart = useSWR(!context.demo && settings.data && !settings.error ? ['payroll-chart',context.actor,context.site] : null, () => getAllAccounts(context.site), { keepPreviousData: false })
  const configuration = context.demo ? { mapping: demoPayrollMapping, lockedThrough: null } : settings.data
  const accounts = context.demo ? demoPayrollAccounts.map(a => ({...a, active: true, id: a.code})) : chart.data
  const failed = settings.error || chart.error
  const { mapping, lockedThrough } = configuration ?? {}
  const selected = (key: typeof roles[number][0]) => edits[key] ?? mapping?.[key] ?? ''
  const dirty = roles.some(([key]) => selected(key) !== (mapping?.[key] ?? ''))
  const valid = new Set(roles.map(([key]) => selected(key))).size === roles.length &&
    roles.every(([key,,type]) => accounts?.some(a => a.active && a.type === type && a.code === selected(key)))

  async function saveMapping() {
    if (context.demo || saving || !dirty || !valid) return
    setSaving(true); setSaveError(false)
    try {
      await configurePayrollAccounts(context, Object.fromEntries(roles.map(([key]) => [key, selected(key)])))
      await settings.mutate()
      setEdits({}); setMessage(p('accountsSaved'))
    } catch {
      setSaveError(true)
    } finally {
      setSaving(false)
    }
  }
  const sections = !failed && configuration && accounts ? [
    { id: 'payroll-account-mapping', title: p('mapping') },
    { id: 'payroll-period-lock', title: p('lock') },
  ] : []

  return <SettingsContentLayout sections={sections}><section className="space-y-6">
    <h1 className="text-2xl font-semibold tracking-tight">{t('layout.sidebar.payrollAccountingSettings')}</h1>
    {failed ? <p role="alert">{p('accountingError')}</p> : !configuration || !accounts ? <PayrollPanelSkeleton view="ledger" label={p('accountingLoading')}/> : <>
    <FinanceStatementCard id="payroll-account-mapping" title={p('mapping')} description={p('mappingHint')}>
      <StatementRows title={p('mapping')} rows={roles.map(([key, label, type]) => {
        const options = accounts.filter(a => a.active && a.type === type)
        const saved = mapping?.[key]
        return { label: p(label), value: <select aria-label={p(label)} value={selected(key)} disabled={!!context.demo || saving}
          className="w-full min-w-0 max-w-64 rounded-md border bg-background p-2 text-sm" onChange={event => {
            const code = event.target.value
            setEdits(previous => {
              const next = { ...previous, [key]: code }
              if (code === (saved ?? '')) delete next[key]
              return next
            })
            setMessage(''); setSaveError(false)
          }}>
          <option value="" disabled>{p('unmapped')}</option>
          {saved && !options.some(a => a.code === saved) && <option disabled value={saved}>{saved}</option>}
          {options.map(a => <option key={a.id} value={a.code}>{a.code} · {a.label}</option>)}
        </select> }
      })}/>
      <CardFooter className="flex-wrap justify-between gap-3 border-t bg-muted/5 px-4 py-3 sm:px-6">
        <NavigationLink href="/accounting" className="text-sm underline underline-offset-4">{p('chart')}</NavigationLink>
        {dirty && !context.demo && <Button type="button" disabled={saving || !valid} onClick={saveMapping}>{p('saveMapping')}</Button>}
        {saveError && <p role="alert" className="w-full text-sm text-destructive">{p('accountOperationError')}</p>}
      </CardFooter>
    </FinanceStatementCard>
    <FinanceStatementCard id="payroll-period-lock" title={p('lock')} description={p('lockHint')} action={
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
    </>}
  </section></SettingsContentLayout>
}
