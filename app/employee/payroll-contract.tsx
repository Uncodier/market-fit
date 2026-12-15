'use client'

import useSWR from 'swr'
import { useLocalization } from '@/app/context/LocalizationContext'
import { Configuration } from '@/app/payroll/configuration'
import { demoPayrollSetup } from '@/app/payroll/demo-runs'
import { FieldsSkeleton } from '@/app/hr/people-skeletons'
import { Button } from '@/app/components/ui/button'
import type { PeopleSource } from '@/app/hr/demo-people'
import { readEmployeePayroll } from './actions'
import { EmployeeEarnings } from './employee-earnings'

export function PayrollContract({ source, employee, canRead }: { source: PeopleSource; employee: string; canRead: boolean }) {
  const { t } = useLocalization()
  const { scope, demo } = source
  const result = useSWR(scope && canRead ? ['employee-payroll', scope, employee] : null, () => readEmployeePayroll(scope, employee))
  if (!demo && !canRead) return <p className="text-sm text-muted-foreground">{t('workforce.employee.contractOwner')}</p>
  if (result.error) return <div className="space-y-2" role="alert"><p>{t('workforce.payroll.loadError')}</p>
    <Button size="sm" variant="outline" onClick={() => void result.mutate()}>{t('common.retry')}</Button></div>
  const data = demo ? demoPayrollSetup(demo) : result.data
  if (!data) return <FieldsSkeleton label={t('workforce.payroll.loading')} />
  const employees = data.employees.filter(row => row.id === employee)
  if (!employees.length) return <p role="alert">{t('workforce.employee.unavailable')}</p>
  const context = demo ? { site: demo.siteId, actor: 'demo-viewer', demo } : scope
  if (!context) return null
  return <div className="space-y-6">
    <Configuration context={context} employeeId={employee} data={{ ...data, employees }} reload={result.mutate} />
    {data.calendar && <EmployeeEarnings key={`${context.site}:${context.actor}:${employee}`} scope={demo ? undefined : scope} employee={employee} currency={data.calendar.currency} />}
  </div>
}