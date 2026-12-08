'use client'

import { useLocalization } from '@/app/context/LocalizationContext'
import { DocumentListHead, DocumentListRow, EntityCell, StatusDot, documentListShellClassName } from '@/app/components/documents/document-list'
import { Button } from '@/app/components/ui/button'
import { Eye } from '@/app/components/ui/icons'
import { Skeleton } from '@/app/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHeader, TableRow } from '@/app/components/ui/table'
import { openEnd, type ContractRow } from './model'

export function ContractsSkeleton() {
  return <div className="space-y-2 p-4" role="status" aria-busy="true">
    {Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-12 w-full" />)}
  </div>
}

export function ContractsTable({ rows, currency, onOpen }: { rows: ContractRow[]; currency: string; onOpen: (id: string) => void }) {
  const { t, locale } = useLocalization()
  const money = new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 4 })
  return <div className={documentListShellClassName()}>
    <Table className="min-w-[680px]">
      <TableHeader><TableRow className="hover:bg-transparent">
        {[t('workforce.payroll.employee'), t('workforce.contracts.status'), t('workforce.payroll.effectiveDates'),
          t('workforce.payroll.basis'), t('workforce.payroll.rate', { currency })].map(title => <DocumentListHead key={title}>{title}</DocumentListHead>)}
        <DocumentListHead />
      </TableRow></TableHeader>
      <TableBody>{rows.map(row => <DocumentListRow key={row.id} onClick={() => onOpen(row.id)}>
        <TableCell><EntityCell name={row.employee} secondary={row.contract_type} secondaryMono={false} /></TableCell>
        <TableCell><StatusDot status={row.status === 'upcoming' ? 'pending' : row.status} label={t(`workforce.contracts.${row.status}`)} /></TableCell>
        <TableCell className="whitespace-nowrap">{row.starts} – {row.ends === openEnd ? t('workforce.payroll.openEnd') : row.ends}</TableCell>
        <TableCell>{t(`workforce.payroll.${row.basis}`)}</TableCell>
        <TableCell className="tabular-nums">{money.format(row.rate)}</TableCell>
        <TableCell className="text-right"><Button type="button" variant="ghost" size="icon" aria-label={`${t('workforce.contracts.view')}: ${row.employee}`}
          onClick={e => { e.stopPropagation(); onOpen(row.id) }}><Eye className="size-4" /></Button></TableCell>
      </DocumentListRow>)}</TableBody>
    </Table>
  </div>
}