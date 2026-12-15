import type { ReactNode } from 'react'
import { Table, TableBody, TableCell, TableHead, TableRow } from '@/app/components/ui/table'

export function StatementRows({ title, rows }: {
  title: string
  rows: { label: string; value: ReactNode }[]
}) {
  return <Table aria-label={title}>
    <TableBody>{rows.map(({ label, value }) => <TableRow key={label} className="hover:bg-transparent">
      <TableHead scope="row" className="h-auto px-4 py-3 sm:px-6">{label}</TableHead>
      <TableCell className="break-words px-4 py-3 text-right font-medium tabular-nums sm:px-6">{value}</TableCell>
    </TableRow>)}</TableBody>
  </Table>
}