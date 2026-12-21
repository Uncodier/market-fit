'use client'

import { useLocalization } from '@/app/context/LocalizationContext'
import { DocumentListHead, DocumentListRow, EntityCell, StatusDot, documentListShellClassName } from '@/app/components/documents/document-list'
import { Button } from '@/app/components/ui/button'
import { Eye } from '@/app/components/ui/icons'
import { Skeleton } from '@/app/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHeader, TableRow } from '@/app/components/ui/table'
import { usePayrollText } from '@/app/payroll/workspace'
import { attendanceLabel, openEnd, type ContractRow } from './model'

export function ContractsSkeleton() {
  return <div className="space-y-2 p-4" role="status" aria-busy="true">
    {Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-12 w-full" />)}
  </div>
}

export function ContractsTable({ rows, currency, onOpen }: { rows: ContractRow[]; currency: string; onOpen: (id: string) => void }) {
  const { t, locale } = useLocalization()
  const { p } = usePayrollText()
  const money = new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 4 })
  return <div className={documentListShellClassName()}>
    <Table className="min-w-[900px]">
      <TableHeader><TableRow className="hover:bg-transparent">
        {[p('employee'), t('workforce.contracts.status'), p('effectiveDates'), p('basis'),
          p('rate', { currency }), p('frequency')].map(title => <DocumentListHead key={title}>{title}</DocumentListHead>)}
        <DocumentListHead />
      </TableRow></TableHeader>
      <TableBody>{rows.map(row => <DocumentListRow key={row.id} onClick={() => onOpen(row.id)}>
        <TableCell><EntityCell name={row.employee} secondary={row.contract_type} secondaryMono={false} /></TableCell>
        <TableCell><StatusDot status={row.status === 'upcoming' ? 'pending' : row.status} label={t(`workforce.contracts.${row.status}`)} /></TableCell>
        <TableCell className="whitespace-nowrap">{row.starts} – {row.ends === openEnd ? p('openEnd') : row.ends}</TableCell>
        <TableCell>{p(row.basis)}<div className="text-xs text-muted-foreground">{p(attendanceLabel(row))}</div></TableCell>
        <TableCell className="tabular-nums">{money.format(row.rate)} <span className="whitespace-nowrap">{p(`rateUnit.${row.rate_unit}`)}</span></TableCell>
        <TableCell>{p(`frequency.${row.frequency}`)}<div className="text-xs text-muted-foreground">
          {row.pay_lag ? p('payAfterEnd', { days: row.pay_lag }) : p('payAtEnd')}
        </div></TableCell>
        <TableCell className="text-right"><Button type="button" variant="ghost" size="icon" aria-label={`${t('workforce.contracts.view')}: ${row.employee}`}
          onClick={e => { e.stopPropagation(); onOpen(row.id) }}><Eye className="size-4" /></Button></TableCell>
      </DocumentListRow>)}</TableBody>
    </Table>
  </div>
}