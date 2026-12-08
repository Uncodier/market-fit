'use client'

import type { ReactNode } from 'react'
import { DocumentListHead, DocumentListRow, MoneyCell, StatusDot, documentListShellClassName } from '@/app/components/documents/document-list'
import { Table, TableBody, TableCell, TableFooter, TableHeader, TableRow } from '@/app/components/ui/table'
import { EmployeeEvidenceDialog } from './employee-evidence'
import type { Run } from './run-detail'
import { usePayrollText } from './workspace'

const metrics = ['gross', 'withholding', 'net', 'contribution'] as const

export function EmployeeTotals({ result, period, footer }: { result: Run; period: string; footer?: ReactNode }) {
  const { p, money } = usePayrollText()
  const { currency, employees } = result.snapshot
  return <section className="min-w-0 space-y-3">
    <h2 className="text-lg font-semibold">{p('employeeTotals')}</h2>
    <div className={documentListShellClassName()}>
      <Table aria-label={p('employeeTotals')} className="block lg:table">
        <TableHeader className="sr-only lg:not-sr-only lg:table-header-group lg:bg-muted/30">
          <TableRow><DocumentListHead>{p('employee')}</DocumentListHead><DocumentListHead>{p('status')}</DocumentListHead>
            {metrics.map(key => <DocumentListHead align="right" key={key}>{p(key)}</DocumentListHead>)}
          </TableRow>
        </TableHeader>
        <TableBody className="block lg:table-row-group">
          {employees.map(employee => {
            const state = employee.issues.length ? 'blocked' : result.state
            return <DocumentListRow key={employee.employee} accent="none" className="grid cursor-default grid-cols-2 gap-x-4 gap-y-2 p-4 lg:table-row lg:p-0">
              <TableCell className="min-w-0 p-0 lg:px-4 lg:py-3.5"><EmployeeEvidenceDialog employee={employee} currency={currency} period={period}/></TableCell>
              <TableCell className="p-0 text-right lg:px-4 lg:py-3.5 lg:text-left"><StatusDot status={state} label={p(state)}/></TableCell>
              {metrics.map(key => <TableCell key={key} className="col-span-2 flex min-w-0 items-baseline justify-between gap-3 p-0 text-right [overflow-wrap:anywhere] lg:table-cell lg:px-4 lg:py-3.5">
                <span aria-hidden className="text-left text-sm text-muted-foreground lg:hidden">{p(key)}</span>
                <MoneyCell amountLabel={money(employee[key], currency)}/>
              </TableCell>)}
            </DocumentListRow>
          })}
          {!employees.length && <TableRow className="block lg:table-row"><TableCell colSpan={6} className="block py-6 text-center text-muted-foreground lg:table-cell">{p('noEmployees')}</TableCell></TableRow>}
        </TableBody>
        {footer && <TableFooter className="block border-t bg-muted/30 font-normal text-foreground lg:table-footer-group">
          <TableRow className="block border-0 hover:bg-transparent lg:table-row">
            <TableCell colSpan={metrics.length + 2} className="block whitespace-normal lg:table-cell">{footer}</TableCell>
          </TableRow>
        </TableFooter>}
      </Table>
    </div>
  </section>
}