import { DocumentListHead, documentListShellClassName } from "@/app/components/documents/document-list-frame"
import { Skeleton } from "@/app/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/app/components/ui/table"

const columns = ["w-72", "w-40", "w-60", "w-32", "w-44"]

export function RecordsTableSkeleton() {
  return (
    <div role="status" aria-label="Loading records" aria-busy="true" className={documentListShellClassName("w-[994px] min-w-full overflow-clip")}>
      <Table scrollable={false} aria-hidden="true" className="motion-reduce:[&_.animate-pulse]:animate-none">
        <TableHeader><TableRow>
          {columns.map((width, index) => <DocumentListHead key={width} className={width}>
            <Skeleton className={`h-3 w-16 ${index === 4 ? "ml-auto" : ""}`} />
          </DocumentListHead>)}
        </TableRow></TableHeader>
        <TableBody>
          <TableRow><TableCell colSpan={columns.length} className="py-2.5"><Skeleton className="h-4 w-20" /></TableCell></TableRow>
          {Array.from({ length: 6 }, (_, index) => <TableRow key={index}>
            {columns.map((width, column) => <TableCell key={width} className="h-10 px-4 py-1">
              <Skeleton className={`h-4 ${column === 4 ? "ml-auto w-20" : "w-2/3"}`} />
            </TableCell>)}
          </TableRow>)}
        </TableBody>
      </Table>
    </div>
  )
}
