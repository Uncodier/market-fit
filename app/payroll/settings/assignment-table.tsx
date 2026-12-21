import type { z } from 'zod'
import type { setup } from '@/lib/payroll/contracts'
import { TermsTable } from './terms-table'
import { usePayrollText } from '../workspace'

/** Only render inside the authorized payroll configuration panel. */
export function AssignmentTable({ employees, currency }: { employees: z.infer<typeof setup>['employees']; currency: string }) {
  const { p } = usePayrollText()
  const columns = [p('employee'),p('termsType'),p('effectiveDates'),p('basis'),p('rate',{currency})]
  return <TermsTable title={p('assignments')} columns={columns} rows={employees.flatMap(e => e.assignments.length ? e.assignments.map(a=>({key:a.id,cells:[
    <strong key="name" className="font-medium">{e.name}</strong>,a.contract_type,`${a.starts} – ${a.ends==='9999-12-31'?p('openEnd'):a.ends}`,p(a.basis),<span key="rate" className="font-mono tabular-nums">{a.rate} {a.basis==='fixed' && p(`rateUnit.${a.rate_unit ?? 'weekly'}`)}</span>,
  ]})) : [{key:e.id,cells:[<strong key="name" className="font-medium">{e.name}</strong>,p('noTerms'),'—','—','—']}])} />
}
