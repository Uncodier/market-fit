import type { ReactNode } from 'react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/app/components/ui/table'

/** Keep the same table and column order on mobile; present each row as labelled values. */
export function TermsTable({ title, columns, rows }: { title: string; columns: string[]; rows: {key:string;cells:ReactNode[]}[] }) {
  return <Table aria-label={title} className="block w-full md:table md:table-auto">
    <TableHeader className="sr-only bg-muted/30 md:not-sr-only md:table-header-group"><TableRow>
      {columns.map(label=><TableHead scope="col" key={label}>{label}</TableHead>)}
    </TableRow></TableHeader>
    <TableBody className="block md:table-row-group">{rows.map(row=><TableRow key={row.key} className="grid gap-2 px-4 py-3 md:table-row md:p-0">
      {row.cells.map((cell,i)=><TableCell key={columns[i]} className="flex min-w-0 items-baseline justify-between gap-3 p-0 text-right [overflow-wrap:anywhere] md:table-cell md:p-3 md:text-left">
        <span className="text-left text-xs text-muted-foreground md:hidden" aria-hidden>{columns[i]}</span><div className="min-w-0">{cell}</div>
      </TableCell>)}
    </TableRow>)}</TableBody>
  </Table>
}
