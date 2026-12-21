import { demoApprovedWeek, type WorkforceDemo } from '@/lib/demo-data/workforce'
import type { Run } from './run-detail'
import type { setup } from '@/lib/payroll/contracts'
import type { z } from 'zod'
import { demoPayrollPaymentReference } from './demo-accounts'

const addDays = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10)
const hourlyRate = 25
const terms = { contract_type: 'Standard hourly', basis: 'hourly' as const, multiplier: 1.5, withholding_pct: 10, contribution_pct: 5,
  frequency:'weekly' as const, rate_unit:'hourly' as const, attendance_required:true, pay_lag:0 }
const assignment = (employee: string, starts: string) => ({ ...terms, id: `demo-assignment:${employee}`, starts, ends: '9999-12-31', rate: hourlyRate })

export function demoPayrollSetup(demo: WorkforceDemo): z.infer<typeof setup> {
  const payLag = Math.round((Date.parse(demo.paidOn) - Date.parse(demo.closedEnd)) / 86400000)
  return {
    calendar: { employer: demo.employer, currency: demo.currency, zone: 'UTC', week_start: 1, pay_lag: payLag },
    employees: demo.employees.map((employee, i) => ({ id: employee.id, name: employee.name, assignments: i < 2 ? [assignment(employee.id, demo.closedStart)] : [] })),
  }
}

/** Same approved eight-hour weekdays as the attendance demo. Never calculate from live evidence. */
export function demoPayrollRun(demo: WorkforceDemo, start: string): Run | null {
  const closed = start === demo.closedStart
  if (!closed && start !== demo.draftStart) return null
  const week = demoApprovedWeek(demo, start)
  const employees = demo.employees.slice(0, 2).map(employee => {
    const rows = week.filter(row => row.employee.id === employee.id)
    const unresolved = rows.some(row => !row.approvalId || !row.intervalId)
    const hours = rows.reduce((sum, row) => sum + row.approvedHours, 0)
    const gross = hourlyRate * hours
    const withholding = gross * terms.withholding_pct / 100, contribution = gross * terms.contribution_pct / 100
    return {
      employee: employee.id, name: employee.name, gross, net: gross - withholding, withholding, contribution,
      issues: unresolved ? ['Unapproved or unresolved time'] : [],
      lines: [{ ordinaryMinutes: hours * 60, extraMinutes: 0, gross, withholding, contribution,
        contract: assignment(employee.id, demo.closedStart),
        segments: rows.flatMap(row => row.intervalId && row.approvalId ? [{ flagged: 0, overDailyCap: 0, overWeeklyCap: 0,
          evidence: { interval_id: row.intervalId, approval_id: row.approvalId, day: row.day, branch: employee.branchId } }] : []),
      }],
    }
  })
  const total = (key: 'gross' | 'withholding' | 'net' | 'contribution') => employees.reduce((sum, e) => sum + e[key], 0)
  return {
    run: closed ? demo.closedRunId : demo.draftRunId, state: closed ? 'closed' : 'draft', revision: 'demo-read-only',
    snapshot: { employer: demo.employer, currency: demo.currency, periodStart: start, periodEnd: closed ? demo.closedEnd : demo.draftEnd,
      payDate: closed ? demo.paidOn : addDays(demo.paidOn, 7), blocked: employees.some(e => e.issues.length > 0), employees,
      gross: total('gross'), net: total('net'), withholding: total('withholding'), contribution: total('contribution') },
    remittances: closed ? [{ id: `demo-remit:${demo.closedRunId}`, employee_id: employees[0].employee, kind: 'wages',
      amount: demo.closed.paidWages, paid_on: demo.paidOn, reference: demoPayrollPaymentReference(demo.paidOn) }] : [],
  }
}

export const demoTemplates = [{ ...terms, id: 'demo-hourly-template', label: 'Standard hourly week',
  daily: 480, weekly: 2400, daily_cap: null, weekly_cap: null }]