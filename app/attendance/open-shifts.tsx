'use client'

import { emptyFromCount } from '@/lib/navigation/list-state'
import { TopBarListState } from '@/app/components/navigation/topbar-primary-actions'
import { useState } from 'react'
import useSWR from 'swr'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/client'
import { useLocalization } from '@/app/context/LocalizationContext'
import { Button } from '@/app/components/ui/button'
import { EntityCell } from '@/app/components/documents/document-list'
import { TableCell, TableRow } from '@/app/components/ui/table'
import { AttendanceTable, AttendanceTime } from './components/attendance-table'
import { useIsMobile } from '@/app/hooks/use-mobile-view'
import { RowCorrectionDialog } from './components/row-correction-dialog'

const rows = z.array(z.object({ employee_id: z.string().uuid(), display_name: z.string(), branch_name: z.string(), opened_at: z.string(), time_zone: z.string(), punch_id: z.string().uuid().nullish() }))
const PAGE_SIZE = 50
export function OpenShifts({ actorId, siteId, locationId }: { actorId: string; siteId: string; locationId: string }) {
  const { t } = useLocalization()
  const mobile = useIsMobile()
  const [offset, setOffset] = useState(0)
  const result = useSWR(['attendance-open-shifts', actorId, siteId, locationId, offset], async () => {
    const { data, error } = await createClient().rpc('attendance_open_shifts', { p_site: siteId, p_location: locationId || null, p_offset: offset })
    if (error) throw new Error('Unable to read open shifts')
    return rows.parse(data)
  }, { refreshInterval: 60000, keepPreviousData: false })
  return <>
    <TopBarListState empty={result.error ? undefined : emptyFromCount(result.data?.length, !offset && !locationId)} />
    <AttendanceTable compact={mobile} label={t('attendance.home.shifts')} columns={(mobile ? ['employee','opened'] : ['employee','branch','opened']).map(k => t(`attendance.home.${k}`))}
    loading={!result.data && !result.error} error={!!result.error}
    message={result.error ? t('attendance.home.shiftsError') : offset && result.data?.length === 0 ? t('attendance.home.noMoreShifts') : undefined}
    empty={result.data?.length === 0 ? { title: t('attendance.home.noShifts'), description: t('attendance.home.noShiftsHint') } : undefined}
    footer={(result.error || offset > 0 || result.data?.length === PAGE_SIZE) && <div className="flex justify-end gap-2 p-2">
      {result.error && <Button size="sm" variant="outline" onClick={() => void result.mutate()}>{t('common.retry')}</Button>}
      {(offset > 0 || result.data?.length === PAGE_SIZE) && <><Button size="sm" variant="outline" disabled={!offset} onClick={() => setOffset(offset - PAGE_SIZE)}>{t('attendance.home.previous')}</Button>
      <Button size="sm" variant="outline" disabled={!!result.error || result.data?.length !== PAGE_SIZE} onClick={() => setOffset(offset + PAGE_SIZE)}>{t('attendance.home.next')}</Button></>}
    </div>}>
    {result.data?.map(row => <TableRow key={row.employee_id}>
      <TableCell><EntityCell name={row.display_name} />{mobile && <span className="mt-1 block break-words text-xs leading-tight text-muted-foreground">{row.branch_name}</span>}</TableCell>{!mobile && <TableCell className="text-muted-foreground">{row.branch_name}</TableCell>}
      <TableCell><AttendanceTime instant={row.opened_at} zone={row.time_zone} />
        {row.punch_id && <div className="mt-2"><RowCorrectionDialog key={row.punch_id} {...{siteId, actorId}} punchId={row.punch_id}
          name={row.display_name} branch={row.branch_name} action="in" recordedAt={row.opened_at} /></div>}</TableCell>
    </TableRow>)}
    </AttendanceTable>
  </>
}
