import { TopBarListState } from '@/app/components/navigation/topbar-primary-actions'
import { useLocalization } from '@/app/context/LocalizationContext'
import { EntityCell } from '@/app/components/documents/document-list'
import { TableCell, TableRow } from '@/app/components/ui/table'
import type { AttendanceScope, AttendanceView } from '../components/attendance-workspace'
import { AttendanceTable, AttendanceTime } from '../components/attendance-table'
import type { AttendanceDemo } from './fixture'

export function DemoNotice({ interactive = false }: { interactive?: boolean }) {
  const { t } = useLocalization()
  return <p className="mb-4 rounded-lg border bg-muted/30 px-4 py-3 text-sm"><strong>{t(interactive ? 'attendance.demo.interactive' : 'attendance.demo.notice')}</strong> {t('attendance.demo.fiction')}{interactive && ` ${t('attendance.demo.temporary')}`}</p>
}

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

  return <>
    <TopBarListState empty={view === 'records' || view === 'shifts' ? rows.length === 0 : undefined} />
    <AttendanceTable compact label={t(`attendance.home.${view}`)} loading={false} columns={[t('attendance.home.employee'), lastColumn]}
    message={selected.length ? undefined : view === 'corrections' ? t('attendance.demo.noCorrections') :
      t(view === 'shifts' ? 'attendance.home.noShifts' : term ? 'attendance.home.noMatches' : 'attendance.home.noRecords')}>
    {selected.map(row => <TableRow key={row.id}>
      <TableCell><EntityCell name={row.employee.name} secondary={`${row.employee.number} · ${branch(row.employee.branchId)}`} /></TableCell>
      <TableCell className="text-right"><span className="font-medium">{row.label}</span><AttendanceTime instant={row.instant} zone="UTC"/>
        {row.manual && <small className="block text-muted-foreground">{t('attendance.home.manualSource')}</small>}</TableCell>
    </TableRow>)}
    </AttendanceTable>
  </>
}