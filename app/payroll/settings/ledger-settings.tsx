'use client'
import { PayrollPanelSkeleton } from '../skeletons'

import { PayrollActionDialog } from '../action-dialog'
import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { getAllAccounts } from '@/app/accounting/chart'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { Input } from '@/app/components/ui/input'
import { CardFooter } from '@/app/components/ui/card'
import { Button } from '@/app/components/ui/button'
import { ChevronDown } from '@/app/components/ui/icons'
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

export function LedgerSettings({ context, onReady }: { context: Context; onReady?: (ready: boolean) => void }) {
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
  const ready = !failed && !!configuration && !!accounts
  useEffect(() => {
    onReady?.(ready)
    return () => onReady?.(false)
  }, [onReady, ready])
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
  if (failed) return <p role="alert">{p('accountingError')}</p>
  if (!configuration || !accounts) return <PayrollPanelSkeleton view="ledger" label={p('accountingLoading')}/>
  return <>
    <FinanceStatementCard id="payroll-account-mapping" title={p('mapping')} description={p('mappingHint')}>
      <StatementRows title={p('mapping')} rows={roles.map(([key, label, type]) => {
        const options = accounts.filter(a => a.active && a.type === type)
        const saved = mapping?.[key]
        return { label: p(label), value: <div className="relative ml-auto w-full min-w-0 max-w-xs">
          <select aria-label={p(label)} value={selected(key)} disabled={!!context.demo || saving}
          className="h-11 w-full appearance-none truncate rounded-md border border-input bg-background pl-2.5 pr-9 text-sm" onChange={event => {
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
          </select>
          <ChevronDown aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 opacity-50" />
        </div> }
      })}/>
      <CardFooter className="flex-wrap justify-between gap-3 border-t bg-muted/5 px-4 py-3 sm:px-6">
        <NavigationLink href="/accounting" className="text-sm underline underline-offset-4">{p('chart')}</NavigationLink>
        <Button type="button" disabled={!!context.demo || saving || !dirty || !valid} onClick={saveMapping}>{p('saveMapping')}</Button>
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
  </>
}
