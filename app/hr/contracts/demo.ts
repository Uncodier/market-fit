import { demoPayrollSetup } from '@/app/payroll/demo-runs'
import type { WorkforceDemo } from '@/lib/demo-data/workforce'
import { openEnd, type ContractDetail } from './model'

function shiftDay(day: string, offset: number) {
  const next = new Date(`${day}T00:00:00Z`)
  next.setUTCDate(next.getUTCDate() + offset)
  return next.toISOString().slice(0, 10)
}

export function demoContracts(demo: WorkforceDemo): ContractDetail[] {
  const { employees, calendar } = demoPayrollSetup(demo)
  const rows: ContractDetail[] = employees.flatMap(employee => employee.assignments.map(assignment => ({
    ...assignment, id: `demo-contract-${employee.id}`, basis: assignment.basis === 'fixed' ? 'fixed' : 'hourly', employee: employee.name,
    frequency: 'weekly', pay_lag: calendar?.pay_lag ?? 0, rate_unit: assignment.rate_unit ?? 'hourly', attendance_required: true,
    employee_id: employee.id, status: 'active', daily: null, weekly: null, daily_cap: null, weekly_cap: null,
    multiplier: 1.5, withholding_pct: 10, contribution_pct: 5, reason: 'Demo payroll assignment',
    last_employment_day: null, revisable: false,
  })))
  const [upcomingEmployee, historicalEmployee] = rows
  if (!upcomingEmployee || !historicalEmployee) return rows

  const currentEnd = shiftDay(demo.today, 13)
  const upcoming: ContractDetail = {
    ...upcomingEmployee, id: `${upcomingEmployee.id}-upcoming`, starts: shiftDay(currentEnd, 1), ends: openEnd,
    status: 'upcoming', contract_type: 'Permanent hourly', rate: 28, reason: 'Demo scheduled rate increase',
  }
  const expired: ContractDetail = {
    ...historicalEmployee, id: `${historicalEmployee.id}-expired`, starts: shiftDay(historicalEmployee.starts, -42),
    ends: shiftDay(historicalEmployee.starts, -1), status: 'expired', contract_type: 'Fixed-term hourly',
    rate: 22, reason: 'Demo initial fixed-term assignment',
  }

  // Keep the same employee IDs and rates for the closed and draft payroll weeks.
  return [upcoming, { ...upcomingEmployee, ends: currentEnd }, ...rows.slice(1), expired]
}