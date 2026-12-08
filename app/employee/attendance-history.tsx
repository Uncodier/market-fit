'use client'

import { useState, type Dispatch, type SetStateAction } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import { useLocalization } from '@/app/context/LocalizationContext'
import { Button } from '@/app/components/ui/button'
import { TableCell, TableRow } from '@/app/components/ui/table'
import { AttendanceTable, AttendanceTime } from '@/app/attendance/components/attendance-table'
import { ManualAttendanceDialog } from '@/app/attendance/components/manual-attendance-dialog'
import { getAttendanceDemo } from '@/app/attendance/demo/fixture'
import { readBranches } from '@/app/hr/people-actions'
import { Pages } from '@/app/hr/workspace'
import type { PeopleSource } from '@/app/hr/demo-people'
import { readEmployeeAttendance } from './actions'

const pageSize = 10
export type AttendanceRows = Awaited<ReturnType<typeof readEmployeeAttendance>>
type Employee = { id: string; location_id: string | null }

export function AttendanceHistory({ source, employee, offset, onPageChange, canAdd, demoRows, setDemoRows }: {
  source: PeopleSource; employee: Employee; offset: number; onPageChange: (offset: number) => void; canAdd: boolean
  demoRows: AttendanceRows; setDemoRows: Dispatch<SetStateAction<AttendanceRows>>
}) {
  const { t } = useLocalization()
  const label = (key: string) => t(`attendance.home.${key}`)
  const { scope, demo } = source
  const { mutate } = useSWRConfig()
  const [saved, setSaved] = useState(false)
  const result = useSWR(scope ? ['employee-attendance', scope.actor, scope.site, employee.id, offset] : null,
    () => readEmployeeAttendance(scope, employee.id, offset))
  const branches = useSWR(scope && canAdd ? ['branches', scope] : null, () => readBranches(scope))
  const preview = demo ? getAttendanceDemo(demo.siteId)?.punches.filter(punch => punch.employee.id === employee.id).map(punch => ({
    id: punch.id, action: punch.action, recordedAt: punch.instant, timeZone: 'UTC',
    branch: demo.branches.find(branch => branch.id === punch.employee.branchId)?.name ?? null,
  })) ?? [] : []
  const rows = demo ? [...demoRows, ...preview].sort((a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt))
    .slice(offset, offset + pageSize + 1) : result.data
  const loading = !demo && !rows && !result.error
  const availableBranches = demo?.branches ?? branches.data ?? []
  const defaultBranch = availableBranches.find(branch => branch.id === employee.location_id)?.id ?? ''
  const demoEmployee = demo?.employees.find(row => row.id === employee.id && row.active)

  return <div className="min-w-0 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-semibold">{t('workforce.employee.attendance')}</h2>
      {canAdd && <div className="flex items-center gap-2">
        {branches.error && <Button size="sm" variant="outline" onClick={() => void branches.mutate()}>{t('common.retry')}</Button>}
        <ManualAttendanceDialog siteId={scope?.site ?? ''} actorId={scope?.actor ?? ''} employeeId={employee.id}
          branches={availableBranches} branch={defaultBranch}
          day={demo?.today ?? new Date().toISOString().slice(0, 10)}
          demo={demo ? {
            employees: demoEmployee ? [{ id: demoEmployee.id, display_name: demoEmployee.name, employee_number: demoEmployee.number }] : [],
            record: ({ locationId, action, recordedAt }) => {
              const branch = availableBranches.find(row => row.id === locationId)
              if (!demoEmployee || !branch || [...preview, ...demoRows].some(row => Date.parse(row.recordedAt) === Date.parse(recordedAt))) return false
              setDemoRows(current => [...current, { id: `manual:${employee.id}:${recordedAt}`, branch: branch.name, action, recordedAt, timeZone: 'UTC' }])
              return true
            },
          } : undefined}
          onSaved={() => {
            if (scope) void mutate(key => Array.isArray(key) && key[0] === 'employee-attendance' &&
              key[1] === scope.actor && key[2] === scope.site && key[3] === employee.id, undefined, { revalidate: true })
            onPageChange(0)
            setSaved(true)
          }} />
      </div>}
    </div>
    {saved && <p role="status" className="text-sm text-muted-foreground">{label('manualSaved')}</p>}
    <AttendanceTable compact label={label('records')} columns={['branch','action','recorded'].map(label)} loading={loading} error={!!result.error}
      message={result.error ? label('recordsError') : rows?.length === 0 ? label('noRecords') : undefined}
      footer={<div className="flex flex-wrap items-center justify-end gap-x-2 px-4">
        {result.error && <Button size="sm" variant="outline" onClick={() => void result.mutate()}>{t('common.retry')}</Button>}
        <Pages offset={offset} more={!result.error && (rows?.length ?? 0) > pageSize} go={onPageChange} size={pageSize} alwaysShow />
      </div>}>
      {rows?.slice(0, pageSize).map(row => <TableRow key={row.id}>
        <TableCell className="whitespace-normal">{row.branch ?? label('unknownBranch')}</TableCell>
        <TableCell>{label(row.action)}</TableCell>
        <TableCell><AttendanceTime instant={row.recordedAt} zone={row.timeZone} /></TableCell>
      </TableRow>)}
    </AttendanceTable>
  </div>
}