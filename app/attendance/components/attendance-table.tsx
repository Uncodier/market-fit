'use client'

import type { ReactNode } from 'react'
import { DocumentListHead, documentListShellClassName } from '@/app/components/documents/document-list'
import { Table, TableHeader, TableRow, TableBody, TableCell, TableFooter } from '@/app/components/ui/table'
import { ClipboardList } from '@/app/components/ui/icons'
import { EmptyCard } from '@/app/components/ui/empty-card'
import { Skeleton } from '@/app/components/ui/skeleton'
import { useLocalization } from '@/app/context/LocalizationContext'

export function AttendanceTable({ label, columns, loading, message, error, empty, children, footer, compact = false, stacked = false }: {
  label: string; columns: string[]; loading: boolean; message?: string; error?: boolean
  empty?: { title: string; description: string }
  children?: ReactNode; footer?: ReactNode; compact?: boolean; stacked?: boolean
}) {
  const { t } = useLocalization()
  if (!loading && !error && !message && empty) return <>
    <EmptyCard fill icon={<ClipboardList />} {...empty} />
    {footer}
  </>
  return <div className={documentListShellClassName()}>
    {loading && <span className="sr-only" role="status">{t('attendance.home.loading')}</span>}
    <Table aria-label={label} aria-busy={loading} className={stacked ? 'max-md:block max-md:[&_thead]:sr-only max-md:[&_tbody]:block max-md:[&_tbody_tr]:grid max-md:[&_tbody_tr]:py-2 max-md:[&_td]:min-w-0 md:min-w-[680px]' : compact ? 'w-full' : 'min-w-[680px]'}>
      <TableHeader className="sticky top-0 z-10 bg-card"><TableRow className="hover:bg-transparent">
        {columns.map((column, index) => <DocumentListHead key={column} align={index === columns.length - 1 ? 'right' : 'left'}>{column}</DocumentListHead>)}
      </TableRow></TableHeader>
      <TableBody className="[&_tr]:border-border/50 [&_td]:px-4 [&_td]:py-1.5">
        {loading ? Array.from({ length: 6 }, (_, i) => <TableRow key={i} aria-hidden="true" className="[&_.animate-pulse]:motion-reduce:animate-none">
          {columns.map(col => <TableCell key={col}><Skeleton className="my-1 h-4 w-2/3" /></TableCell>)}
        </TableRow>) : message ? <TableRow className="hover:bg-transparent"><TableCell colSpan={columns.length}>
          <p role={error ? 'alert' : 'status'} className="sticky left-4 flex w-fit max-w-xs items-center gap-2 py-4 text-sm text-muted-foreground">
            <ClipboardList className="size-4 shrink-0" aria-hidden />{message}
          </p>
        </TableCell></TableRow> : children}
      </TableBody>
      {!loading && footer && <TableFooter className="border-t border-border/50 bg-card font-normal text-foreground">
        <TableRow className="border-0 hover:bg-transparent"><TableCell colSpan={columns.length} className="p-0">{footer}</TableCell></TableRow>
      </TableFooter>}
    </Table>
  </div>
}

export function AttendanceTime({ instant, zone }: { instant: string; zone: string }) {
  const { locale } = useLocalization()
  return <time dateTime={instant} className="block text-right text-xs tabular-nums">
    {new Date(instant).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: zone })}
    <span className="block text-muted-foreground">{zone}</span>
  </time>
}
