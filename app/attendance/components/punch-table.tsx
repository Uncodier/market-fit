'use client'

import { emptyFromCount } from '@/lib/navigation/list-state'
import { TopBarListState } from '@/app/components/navigation/topbar-primary-actions'
import useSWR from 'swr'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/client'
import { useLocalization } from '@/app/context/LocalizationContext'
import { EntityCell, StatusDot } from '@/app/components/documents/document-list'
import { TableRow, TableCell } from '@/app/components/ui/table'
import { listAttendancePunches } from '../clock-actions'
import { AttendanceTable, AttendanceTime } from './attendance-table'
import { useIsMobile } from '@/app/hooks/use-mobile-view'

import { punchKey } from './punch-key'
import { RowCorrectionDialog } from './row-correction-dialog'


// Resolve only identities referenced by the authorized result (including inactive branches).
async function names(siteId: string, table: 'attendance_employees' | 'locations', ids: string[]) {
  const result = new Map<string, { label: string; employee_number?: string | null }>()
  const unique = [...new Set(ids)]
  const db = createClient()
  for (let i = 0; i < unique.length; i += 100) {
    const fields = table === 'locations' ? 'id,label:name' : 'id,label:display_name,employee_number'
    const { data, error } = await db.from(table).select(fields).eq('site_id', siteId).in('id', unique.slice(i, i + 100))
    if (error) throw new Error('Name lookup unavailable')
    for (const row of z.array(z.object({ id: z.string(), label: z.string(), employee_number: z.string().nullish() })).parse(data)) result.set(row.id, row)
  }
  return result
}

export function PunchTable({ actorId, siteId, location, day, query }: { actorId: string; siteId: string; location: string; day: string; query: string }) {
  const { t } = useLocalization()
  const mobile = useIsMobile()
  const punches = useSWR(day ? punchKey(actorId, siteId, location, day) : null, async () => {
    const start = new Date(`${day}T00:00:00Z`)
    const { data, error } = await listAttendancePunches({ siteId, locationId: location || undefined,
      from: start.toISOString(), to: new Date(+start + 86400000).toISOString() })
    if (!data || error) return null
    const [employees, branches] = await Promise.all([
      names(siteId, 'attendance_employees', data.map(row => row.employeeId)),
      names(siteId, 'locations', data.flatMap(row => row.scanLocationId ? [row.locationId, row.scanLocationId] : [row.locationId])),
    ])
    return { rows: data, employees, branches }
  }, { keepPreviousData: false })
  const result = punches.data
  const failed = result === null || !!punches.error
  const branchName = (id: string) => result?.branches.get(id)?.label || t('attendance.home.unknownBranch')
  const term = query.trim().toLocaleLowerCase()
  const filtered = result?.rows.filter(row => !term || [result.employees.get(row.employeeId)?.label, result.employees.get(row.employeeId)?.employee_number, branchName(row.locationId), t(`attendance.home.${row.action}`)]
    .some(value => value?.toLocaleLowerCase().includes(term)))
  return <>
    <TopBarListState empty={failed ? undefined : emptyFromCount(result?.rows.length, !location)} />
    <AttendanceTable compact={mobile} label={t('attendance.home.records')} columns={(mobile ? ['employee','recorded'] : ['employee','branch','action','status','recorded','correctionColumn']).map(k => t(`attendance.home.${k}`))}
    loading={!!day && !result && !failed} error={failed}
    message={!day ? t('attendance.home.chooseDay') : failed ? t('attendance.home.recordsError') : term && filtered?.length === 0 ? t('attendance.home.noMatches') : undefined}
    empty={filtered?.length === 0 ? {
      title: t('attendance.home.noRecords'),
      description: t('attendance.home.noRecordsHint'),
    } : undefined}>
    {result && filtered?.map(row => {
      const name = result.employees.get(row.employeeId)?.label || t('attendance.home.unknownEmployee')
      const correction = <RowCorrectionDialog {...{siteId, actorId, name}} punchId={row.id} branch={branchName(row.locationId)} action={row.action} recordedAt={row.recordedAt} />
      return <TableRow key={row.id}>
      <TableCell><EntityCell name={name} secondary={result.employees.get(row.employeeId)?.employee_number} />
        {mobile && <><span className="mt-1 block break-words text-xs leading-tight text-muted-foreground">{branchName(row.locationId)}</span>
          <div className="mt-2">{correction}</div></>}</TableCell>
      {!mobile && <TableCell className="text-muted-foreground">{branchName(row.locationId)}</TableCell>}
      <TableCell className={mobile ? 'text-right' : undefined}>{t(`attendance.home.${row.action}`)}
        {mobile && <AttendanceTime instant={row.recordedAt} zone={row.timeZone} />}
        {row.channel === 'manual' ? <small className="block text-muted-foreground">{t('attendance.home.manualSource')}</small> :
          row.channel === 'remote_web' ? <small className="block text-muted-foreground">{t('attendance.home.remote')}</small> :
          row.scanLocationId && row.scanLocationId !== row.locationId && <small className="block text-muted-foreground">{t('attendance.home.rotating', { branch: branchName(row.scanLocationId) })}</small>}
      </TableCell>
      {!mobile && <><TableCell><StatusDot status={row.status} label={t('attendance.home.confirmed')} /></TableCell>
      <TableCell><AttendanceTime instant={row.recordedAt} zone={row.timeZone} /></TableCell>
      <TableCell className="text-right">{correction}</TableCell></>}
    </TableRow>})}
    </AttendanceTable>
  </>
}
