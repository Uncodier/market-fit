import type { WorkforceDemo } from './workforce'

/** The closed run owns these balances. They are not vendor bills or expenses. */
export function demoPayrollObligations({ closed, closedRunId, closedStart, currency, paidOn }: WorkforceDemo) {
  const run = { run_id: closedRunId, period_start: closedStart, currency }
  return [
    { ...run, kind: 'contribution', due_date: null, outstanding: closed.contribution },
    { ...run, kind: 'wages', due_date: paidOn, outstanding: closed.net - closed.paidWages },
    { ...run, kind: 'withholding', due_date: null, outstanding: closed.withholding },
  ].filter(row => row.outstanding > 0)
}