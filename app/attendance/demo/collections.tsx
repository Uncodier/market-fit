import { TopBarListState } from '@/app/components/navigation/topbar-primary-actions'
import { useLocalization } from '@/app/context/LocalizationContext'
import { EntityCell } from '@/app/components/documents/document-list'
import { TableCell, TableRow } from '@/app/components/ui/table'
import type { AttendanceScope, AttendanceView } from '../components/attendance-workspace'
import { AttendanceTable, AttendanceTime } from '../components/attendance-table'
import type { AttendanceDemo } from './fixture'

export type DemoPunch = AttendanceDemo['punches'][number] & { manual?: boolean }

export function DemoCollection({ demo, view, day, location, query, punches = demo.punches }: Pick<AttendanceScope, 'day'|'location'|'query'> & { demo:AttendanceDemo; view:AttendanceView; punches?: DemoPunch[] }) {
  const { t } = useLocalization()
  const { correction, workforce } = demo
  const branch = (id:string) => workforce.branches.find(b => b.id === id)?.name
  const term = query.trim().toLocaleLowerCase()
  const latest = new Map<string, DemoPunch>()
  if (view === 'shifts') for (const punch of punches) {
    if ((punch.day === workforce.today || punch.manual) && !latest.has(punch.employee.id)) latest.set(punch.employee.id, punch)
  }
  const rows = view === 'shifts' ? [...latest.values()].filter(p => p.action === 'in').map(p => ({ ...p, label:t('attendance.demo.clockedIn') })) :
    view === 'corrections' ? [{ id: 'demo-correction', employee:correction.employee, instant:`${correction.day}T09:00:00Z`, label:t('attendance.demo.pending'), manual: false }] :
    punches.filter(p => p.day === day).map(p => ({ ...p, label:t(`attendance.home.${p.action}`) }))
  const selected = rows.filter(row => (!location || row.employee.branchId === location) && (view !== 'records' ||
    [row.employee.name,row.employee.number,branch(row.employee.branchId),row.label].some(text => text?.toLocaleLowerCase().includes(term))))
  const lastColumn = view === 'records' ? t('attendance.home.recorded') : view === 'shifts' ? t('attendance.home.opened') : t('attendance.demo.requestedTime')
  const empty = view === 'corrections' ? [t('attendance.demo.noCorrections'), t('attendance.settings.queue.emptyHint')] :
    view === 'shifts' ? [t('attendance.home.noShifts'), t('attendance.home.noShiftsHint')] : [t('attendance.home.noRecords'), t('attendance.home.noRecordsHint')]

  return <>
    <TopBarListState empty={view === 'records' || view === 'shifts' ? rows.length === 0 : undefined} />
    <AttendanceTable compact label={t(`attendance.home.${view}`)} loading={false} columns={[t('attendance.home.employee'), lastColumn]}
    message={view === 'records' && !day ? t('attendance.home.chooseDay') : view === 'records' && term && !selected.length ? t('attendance.home.noMatches') : undefined}
    empty={selected.length ? undefined : { title: empty[0], description: empty[1] }}>
    {selected.map(row => <TableRow key={row.id}>
      <TableCell><EntityCell name={row.employee.name} secondary={`${row.employee.number} · ${branch(row.employee.branchId)}`} /></TableCell>
      <TableCell className="text-right"><span className="font-medium">{row.label}</span><AttendanceTime instant={row.instant} zone="UTC"/>
        {row.manual && <small className="block text-muted-foreground">{t('attendance.home.manualSource')}</small>}</TableCell>
    </TableRow>)}
    </AttendanceTable>
  </>
}