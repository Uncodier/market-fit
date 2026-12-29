'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import { useLocalization } from '@/app/context/LocalizationContext'
import { Button } from '@/app/components/ui/button'
import { Edit, FileText } from '@/app/components/ui/icons'
import { StatusDot } from '@/app/components/documents/document-list'
import { EmptyCard } from '@/app/components/ui/empty-card'
import { FinanceStatementCard } from '@/app/finance/components/statement-card'
import type { PayrollContext } from '@/app/payroll/access'
import { uuid } from '@/lib/payroll/contracts'
import { useContractsAccess } from './access'
import { readContract } from './actions'
import { demoContracts } from './demo'
import { ContractForm } from './form'
import { attendanceLabel, contractsHref, openEnd } from './model'
import { ContractDetailSkeleton } from './ContractsSkeleton'
import { HiringSource } from '../recruitment/source-link'

export function ContractView({ id }: { id: string }) {
  const { context, loading } = useContractsAccess()
  const { t } = useLocalization()
  if (loading) return <ContractDetailSkeleton />
  if (!context) return <p role="alert" className="p-6 text-sm">{t('workforce.employee.contractOwner')}</p>
  return <ContractDetails key={`${context.site}:${context.actor}:${id}`} context={context} id={id} />
}

function ContractDetails({ context, id }: { context: PayrollContext; id: string }) {
  const { site, actor, demo } = context
  const { t, locale } = useLocalization()
  const p = (key: string) => t(`workforce.payroll.${key}`)
  const c = (key: string) => t(`workforce.contracts.${key}`)
  const router = useRouter()
  const { mutate } = useSWRConfig()
  const [editing, setEditing] = useState<string | null>(null)
  const valid = uuid.safeParse(id).success
  const result = useSWR(!demo && valid ? ['hr-contract', site, actor, id] : null, () => readContract({ site, actor }, id))
  const row = demo ? demoContracts(demo).find(row => row.id === id) : result.error ? null : result.data?.contract
  const currency = demo?.currency ?? result.data?.currency
  const title = row?.contract_type

  useEffect(() => {
    if (!title) return
    const update = (title: string) => window.dispatchEvent(new CustomEvent('breadcrumb:update', {
      detail: { path: `${contractsHref}/${encodeURIComponent(id)}`, parentTitle: t('layout.sidebar.contracts'), title },
    }))
    update(title)
    return () => { update(t('layout.sidebar.contracts')) }
  }, [id, title, t])

  const back = <Button asChild variant="outline" size="sm"><Link href={contractsHref}>{c('back')}</Link></Button>
  if (!demo && valid && !result.data && !result.error) return <ContractDetailSkeleton />
  if (!row || !currency) return <div className="p-4 md:p-6"><EmptyCard icon={<FileText className="size-6" />}
    title={c(result.error ? 'loadError' : 'missing')} description={c('missingHint')}
    actionButton={<div className="flex gap-2">{back}{result.error && <Button variant="outline" size="sm" onClick={() => void result.mutate()}>{t('common.retry')}</Button>}</div>} /></div>

  const money = new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 4 })
  const fields = [
    [null, p('employee'), row.employee], ['basis', p('basis'), p(row.basis)], ['starts', p('starts'), row.starts],
    ['ends', p('ends'), row.ends === openEnd ? p('openEnd') : row.ends],
    ['rate', t('workforce.payroll.rate', { currency }), `${money.format(row.rate)} ${p(`rateUnit.${row.rate_unit}`)}`],
    ['frequency', p('frequency'), p(`frequency.${row.frequency}`)], ['pay_lag', p('payLag'), row.pay_lag],
    [row.basis === 'hourly' ? null : 'attendance_required', p('attendanceTracking'), p(attendanceLabel(row))],
    ...(row.basis === 'hourly' ? [
      ['multiplier', p('multiplier'), row.multiplier], ['daily', p('daily'), row.daily], ['weekly', p('weekly'), row.weekly],
      ['daily_cap', p('daily_cap'), row.daily_cap], ['weekly_cap', p('weekly_cap'), row.weekly_cap],
    ] as const : []),
    ['withholding', p('withholdingPct'), row.withholding_pct], ['contribution', p('contributionPct'), row.contribution_pct],
  ] as const
  return <div className="space-y-5 p-4 md:p-6">
    <div className="flex flex-wrap items-center justify-between gap-2">
      {back}
      <HiringSource source={demo?{demo}:{scope:{site,actor}}} employee={row.employee_id} contract={row.id}/>
      {!demo && row.revisable && <Button size="sm" onClick={() => setEditing('type')}><Edit className="mr-1 size-4" />{c('edit')}</Button>}
    </div>
    <FinanceStatementCard title={row.contract_type} description={row.employee} contentClassName="p-4 sm:p-6">
      <StatusDot status={row.status === 'upcoming' ? 'pending' : row.status} label={c(row.status)} />
      <dl className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {fields.map(([field, label, value]) => <div key={label}><dt className="text-sm text-muted-foreground">{label}</dt>
          <dd className="mt-1 text-sm font-medium">{field && !demo && row.revisable ? (
            <button type="button" className="-mx-1 rounded-md px-1 text-left hover:bg-muted/60" onClick={() => setEditing(field)}>
              <span className="sr-only">{label}: </span>{value ?? '—'}
            </button>
          ) : value ?? '—'}</dd></div>)}
        <div className="sm:col-span-2"><dt className="text-sm text-muted-foreground">{p('reason')}</dt>
          <dd className="mt-1 break-words text-sm font-medium">{row.reason}</dd></div>
      </dl>
    </FinanceStatementCard>
    {editing && !demo && row.revisable && <ContractForm focusField={editing} record={row} currency={currency} context={context}
      onClose={() => setEditing(null)} onSaved={next => {
        setEditing(null)
        void result.mutate()
        void mutate(key => Array.isArray(key) && key[0] === 'hr-contracts' && key[1] === site && key[2] === actor)
        router.push(`${contractsHref}/${next}`)
      }} />}
  </div>
}