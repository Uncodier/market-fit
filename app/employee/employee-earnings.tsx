'use client'

import { useRef, useState } from 'react'
import useSWR from 'swr'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/app/components/ui/table'
import { useLocalization } from '@/app/context/LocalizationContext'
import { FinanceStatementCard } from '@/app/finance/components/statement-card'
import { Pages, selectStyle } from '@/app/hr/workspace'
import type { Scope } from '@/app/hr/people-contract'
import { PayrollActionDialog } from '@/app/payroll/action-dialog'
import { usePayrollText } from '@/app/payroll/workspace'
import { addEmployeeEarning, readEmployeeEarnings } from './actions'

export function EmployeeEarnings({ scope, employee, currency }: { scope?: Scope; employee: string; currency: string }) {
  const { p, money } = usePayrollText()
  const { t } = useLocalization()
  const [offset, setOffset] = useState(0)
  const requestId = useRef<string | null>(null)
  const result = useSWR(scope ? ['employee-earnings', scope.actor, scope.site, employee, offset] : null,
    () => readEmployeeEarnings(scope, employee, offset))
  const rows = scope ? result.data : []
  return <FinanceStatementCard title={p('earnings')} description={p('earningsHint')} action={
    <PayrollActionDialog title={p('addEarning')} description={p('earningsHint')} failure={p('earningFailed')} disabled={!scope}
      submit={async form => {
        if (!scope) return
        // Keep the same key if the network drops after the database commits.
        const request = requestId.current ??= crypto.randomUUID()
        await addEmployeeEarning(scope, employee, { request, kind:form.get('kind'), day:form.get('day'),
          description:form.get('description'), amount:Number(form.get('amount')) })
        requestId.current = null
        setOffset(0)
        if (offset === 0) void result.mutate().catch(() => undefined)
      }}>
      <label className="grid gap-1">{p('earningKind')}<select name="kind" className={selectStyle}>
        <option value="bonus">{p('bonus')}</option><option value="commission">{p('commission')}</option></select></label>
      <label className="grid gap-1">{p('earnedOn')}<Input name="day" type="date" required /></label>
      <label className="grid gap-1">{p('earningDescription')}<Input name="description" maxLength={160} required /></label>
      <label className="grid gap-1">{p('earningAmount',{currency})}<Input name="amount" type="number" min="0.01" max="10000000" step="0.01" required /></label>
    </PayrollActionDialog>} contentClassName="px-4 py-3">
    {result.error ? <div role="alert">{p('loadError')} <Button size="sm" variant="outline" onClick={() => void result.mutate().catch(() => undefined)}>{t('common.retry')}</Button></div> :
      !rows ? <p role="status">{p('loading')}</p> : !rows.length ? <p className="text-sm text-muted-foreground">{p('noEarnings')}</p> :
      <Table aria-label={p('earnings')} className="table-auto"><TableHeader><TableRow>
        {['earnedOn','earningKind','earningDescription'].map(key => <TableHead scope="col" key={key}>{p(key)}</TableHead>)}
        <TableHead scope="col" className="text-right">{p('earningAmount',{currency})}</TableHead>
      </TableRow></TableHeader><TableBody>{rows.slice(0,25).map(item => <TableRow key={item.id}>
        <TableCell>{item.day}</TableCell><TableCell>{p(item.kind)}</TableCell><TableCell className="break-words">{item.description}</TableCell>
        <TableCell className="text-right tabular-nums">{money(item.amount,currency)}</TableCell>
      </TableRow>)}</TableBody></Table>}
    <Pages offset={offset} more={(rows?.length ?? 0)>25 && offset<1000000} size={25} go={setOffset}/>
  </FinanceStatementCard>
}