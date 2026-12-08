import { useState } from 'react'
import { CustomSelect } from '@/app/components/ui/custom-select'
import { AttendanceTable } from '../components/attendance-table'
import { TableCell, TableRow } from '@/app/components/ui/table'
import { TimesheetSection } from '../timesheets/presentation'
import type { AttendanceDemo } from './fixture'
import { DemoNotice } from './collections'
import { useLocalization } from '@/app/context/LocalizationContext'

export function DemoTimesheets({ demo }: { demo:AttendanceDemo }) {
  const { t } = useLocalization()
  const { workforce } = demo
  const [period, setPeriod] = useState<'draft'|'closed'>('draft')
  const [employeeId, setEmployee] = useState(demo.correction.employee.id)
  const rows = demo[period].filter(row => row.employee.id === employeeId)
  const branch = workforce.branches.find(b => b.id === rows[0]?.employee.branchId)?.name
  const hours = rows.reduce((sum, row) => sum + row.approvedHours, 0)
  return <div className="grid min-w-0 gap-4 p-4 lg:px-8">
    <DemoNotice />
    <TimesheetSection id="daily-review" title={t('attendance.demo.weeklyReview')} description={t('attendance.demo.reviewHint')}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>{t('attendance.demo.week')}<CustomSelect value={period} onChange={e => setPeriod(e.target.value === 'closed' ? 'closed' : 'draft')}>
          <option value="draft">{t('attendance.demo.draft')} · {workforce.draftStart} – {workforce.draftEnd}</option>
          <option value="closed">{t('attendance.demo.closed')} · {workforce.closedStart} – {workforce.closedEnd}</option>
        </CustomSelect></label>
        <label>{t('attendance.home.employee')}<CustomSelect value={employeeId} onChange={e => setEmployee(e.target.value)}>
          {workforce.employees.slice(0, 2).map(emp => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
        </CustomSelect></label>
      </div>
      <p className="font-medium">{branch} · {t('attendance.demo.approvedHours', {hours})}</p>
      <AttendanceTable compact label={t('attendance.demo.dailyEvidence')} columns={[t('attendance.demo.workDate'), t('attendance.demo.evidence')]} loading={false}>
        {rows.map(row => <TableRow key={row.day}><TableCell>{row.day}</TableCell><TableCell className="text-right">
          {row.start ? `${row.start.slice(11,16)} – ${row.end.slice(11,16)} · ${t('attendance.demo.approvedHours', {hours:row.approvedHours})}` : t('attendance.demo.missingIn',{time:row.end.slice(11,16)})}
          {row.approvalId && <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">{t('attendance.demo.approval')}</summary>
            <p className="break-all">{row.approvalId}</p><p className="break-all">{row.intervalId}</p>
          </details>}
        </TableCell></TableRow>)}
      </AttendanceTable>
      <p className="text-muted-foreground">{period === 'closed' ? t('attendance.demo.closedHint') :
        t('attendance.demo.blockedHint',{name:demo.correction.employee.name,day:demo.correction.day})}</p>
    </TimesheetSection>
  </div>
}