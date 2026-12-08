import { demoApprovedWeek, getWorkforceDemo } from '@/lib/demo-data/workforce'

/** Presentation-only evidence. Never pass these rows to a clock or review action. */
export function getAttendanceDemo(siteId: string, now = new Date()) {
  const workforce = getWorkforceDemo(siteId, now)
  if (!workforce) return null
  const employees = workforce.employees.slice(0, 2)
  const closed = demoApprovedWeek(workforce, workforce.closedStart)
  const draft = demoApprovedWeek(workforce, workforce.draftStart)
  const correction = draft.find(row => !row.start)!
  // Keep the sample shift in the current eight-hour UTC block, including at midnight.
  const hour = Math.floor(now.getUTCHours() / 8) * 8
  const shiftStart = (offset:number) => `${workforce.today}T${String(hour + offset).padStart(2,'0')}:00:00Z`
  const openShift = { employee: employees[1], day: workforce.today, start: shiftStart(0), end: null }
  const today = hour === 0 ? [openShift] : [openShift, { day: workforce.today, employee: employees[0], start:shiftStart(-8), end:shiftStart(0) }]
  const punches = [...closed, ...draft, ...today].flatMap(row => [
    { employee: row.employee, day: row.day, instant: row.start, action: 'in' as const },
    { employee: row.employee, day: row.day, instant: row.end, action: 'out' as const },
  ].flatMap(punch => punch.instant ? [{ ...punch, instant: punch.instant, id: `demo-punch:${punch.employee.id}:${punch.day}:${punch.action}` }] : [])).sort((a,b) => b.instant.localeCompare(a.instant))
  return { workforce, closed, draft, punches, correction, openShift }
}

export type AttendanceDemo = NonNullable<ReturnType<typeof getAttendanceDemo>>