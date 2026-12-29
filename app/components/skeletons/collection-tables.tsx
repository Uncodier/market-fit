import type { ReactElement } from "react"
import { DocumentListHead, documentListShellClassName } from "@/app/components/documents/document-list-frame"
import { Skeleton } from "@/app/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/app/components/ui/table"

// Only presentation belongs here: these rows also render before the workspace is authorized.
export function CollectionTable({ cells, right = [], rows = 6, minWidth, columnClasses = [] }: {
  cells: (string | ReactElement)[]
  right?: number[]
  rows?: number
  minWidth?: string
  columnClasses?: string[]
}) {
  return <div className={documentListShellClassName()}>
    <Table className={minWidth}>
      <TableHeader><TableRow className="hover:bg-transparent">
        {cells.map((_, i) => <DocumentListHead key={i} className={columnClasses[i]} align={right.includes(i) ? "right" : "left"}>
          <Skeleton className={right.includes(i) ? "ml-auto h-3 w-16" : "h-3 w-16"} />
        </DocumentListHead>)}
      </TableRow></TableHeader>
      <TableBody>{Array.from({ length: rows }, (_, row) => <TableRow key={row} className="hover:bg-transparent">
        {cells.map((cell, i) => <TableCell key={i} className={`py-3.5 ${columnClasses[i] ?? ''}`}>
          {typeof cell === "string" ? <Skeleton className={cell} /> : cell}
        </TableCell>)}
      </TableRow>)}</TableBody>
    </Table>
  </div>
}

function entity(title: string, subtitle: string) {
  return <div className="flex items-center gap-3">
    <Skeleton className="h-9 w-9 rounded-full" />
    <div className="space-y-1.5">
      <Skeleton className={`h-4 ${title}`} />
      <Skeleton className={`h-3 ${subtitle}`} />
    </div>
  </div>
}

function amount(width = "w-16", detail = "w-12") {
  return <div className="flex flex-col items-end gap-1.5">
    <Skeleton className={`h-5 ${width}`} />
    {detail && <Skeleton className={`h-3 ${detail}`} />}
  </div>
}

const action = "ml-auto h-8 w-8 rounded-md"

export function ContractRows({ kind }: { kind: 'agreement' | 'template' | 'clause' | 'employment' }) {
  const identity = <div className="flex min-w-0 items-center gap-3">
    <Skeleton className="size-9 shrink-0 rounded-full"/>
    <div className="min-w-0 flex-1 space-y-1.5">
      <Skeleton className="h-4 w-36 max-w-full"/><Skeleton className="h-3 w-20 max-w-full"/>
    </div>
  </div>
  const status = <div className="flex items-center gap-2"><Skeleton className="size-1.5 rounded-full"/><Skeleton className="h-3 w-14"/></div>
  const pair = <div className="space-y-2"><Skeleton className="h-4 w-16"/><Skeleton className="h-3 w-20"/></div>
  if (kind === 'employment') return <CollectionTable minWidth="min-w-[900px]" right={[6]}
    cells={[identity, status, 'h-4 w-full', pair, 'h-4 w-20', pair, action]}/>
  if (kind === 'agreement') return <CollectionTable minWidth="min-w-[760px]"
    cells={[identity, status, 'h-5 w-20', 'h-4 w-24', 'h-4 w-20']}/>
  return <CollectionTable columnClasses={['md:w-[42%] max-md:px-2', 'w-28 md:w-auto', 'hidden md:table-cell', 'hidden md:table-cell']}
    cells={[identity, status, ...(kind === 'template' ? ['h-4 w-10'] : []), 'h-4 w-20']}/>
}

export function SalesTableSkeleton() {
  return <CollectionTable right={[4, 5]} cells={[
    entity("w-36", "w-20"), "h-4 w-20", "h-4 w-16", "h-4 w-24", amount(), action,
  ]} />
}

export function ExpensesTableSkeleton() {
  return <CollectionTable right={[3]} cells={[
    entity("w-32", "w-24"), "h-4 w-16", "h-4 w-20", "ml-auto h-5 w-16", action,
  ]} />
}

export function ChartOfAccountsTableSkeleton() {
  return <CollectionTable rows={8} right={[3]} cells={[entity("w-40", "w-16"), "h-4 w-16", "h-4 w-16", action]} />
}

export function JournalEntriesTableSkeleton() {
  return <div role="status" aria-busy="true" aria-label="Loading journal entries" className="motion-reduce:[&_.animate-pulse]:animate-none">
    <div aria-hidden="true"><CollectionTable rows={5} right={[2, 3, 4]} cells={[
      entity("w-40", "w-20"), "h-4 w-16", "ml-auto h-4 w-16", "ml-auto h-4 w-16", action,
    ]} /></div>
  </div>
}

export function PurchasedSubscriptionsListSkeleton() {
  return <CollectionTable cells={["h-9 w-40", "h-4 w-16", "h-4 w-16", "h-4 w-16", "h-4 w-16", "h-4 w-16"]} />
}

export function OrderLinesTableSkeleton() {
  return <CollectionTable rows={7} minWidth="min-w-[900px]" right={[4]} cells={[
    "h-9 w-48", "h-4 w-20", "h-8 w-24", "h-8 w-28", "ml-auto h-8 w-60",
  ]} />
}

export function QuotesTableSkeleton() {
  return <CollectionTable right={[3, 4]} cells={[
    entity("w-36", "w-20"), "h-4 w-16", "h-4 w-24", amount(), action,
  ]} />
}

export function SubscriptionsListSkeleton() {
  return <CollectionTable right={[3, 4, 5]} cells={[
    entity("w-36", "w-24"), "h-4 w-16", "h-4 w-24", "ml-auto h-4 w-20", amount("w-16", "w-14"), action,
  ]} />
}

export function BillsTableSkeleton() {
  return <CollectionTable cells={[entity("w-32", "w-24"), "h-4 w-20", "h-4 w-24", amount(), action]} />
}

export function ShipmentsTableSkeleton() {
  return <CollectionTable right={[5, 6]} cells={[
    entity("w-36", "w-20"), "h-4 w-20", "h-4 w-28", "h-4 w-24", "h-4 w-24", amount("w-16", ""), action,
  ]} />
}

export function ReservationsTableSkeleton() {
  return <CollectionTable right={[2, 4]} cells={[
    entity("w-36", "w-24"), "h-4 w-20", amount("w-28", "w-16"), "h-4 w-24", action,
  ]} />
}

export function CampaignsTableSkeleton() {
  return <CollectionTable right={[4, 5]} cells={[
    entity("w-40", "w-20"), "h-4 w-16", "h-4 w-16", "h-4 w-24", amount(), amount(),
  ]} />
}

export function SegmentsTableSkeleton() {
  return <CollectionTable right={[3, 4]} cells={[
    entity("w-40", "w-56"), "h-4 w-20", "h-4 w-10", amount("w-16", ""), action,
  ]} />
}

export function PromotionsTableSkeleton() {
  return <CollectionTable right={[4, 5]} cells={[
    entity("w-36", "w-20"), "h-4 w-16", "h-4 w-24", "h-4 w-12", "ml-auto h-5 w-16", action,
  ]} />
}

export function PriceListsTableSkeleton() {
  return <CollectionTable rows={5} right={[4]} cells={[
    entity("w-32", "w-16"), "h-4 w-16", "h-4 w-28", "h-4 w-16", "ml-auto h-5 w-12", action,
  ]} />
}

export function RequirementsTableSkeleton() {
  return <CollectionTable right={[4, 5]} cells={[
    entity("w-40", "w-24"), "h-4 w-16", "h-4 w-14", "h-4 w-24", "ml-auto h-4 w-16", action,
  ]} />
}

export function ModifierGroupsTableSkeleton() {
  return <CollectionTable rows={4} right={[1]} cells={[entity("w-40", "w-24"), "ml-auto h-4 w-10"]} />
}

export function InventoryLevelsSkeleton() {
  return <div className={documentListShellClassName()}>
    <div className="p-6 space-y-4">
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-12 w-full" />
    </div>
  </div>
}

export function CatalogRowsSkeleton() {
  return <>{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-12 w-full" />)}</>
}

export function MovementsTableSkeleton() {
  return <div className={documentListShellClassName()} role="status" aria-busy="true" aria-label="Loading inventory movements">
    <Table><TableBody>{Array.from({ length: 6 }, (_, index) => <TableRow key={index}>
      {Array.from({ length: 7 }, (_, cell) => <TableCell key={cell} className="py-5"><Skeleton className="h-5 w-24" /></TableCell>)}
    </TableRow>)}</TableBody></Table>
  </div>
}

export function ProcurementTableSkeleton({ columns = 4, minWidth }: { columns?: number; minWidth?: string }) {
  return <div aria-hidden="true" className={documentListShellClassName()}><Table className={minWidth}>
    <TableHeader><TableRow>{Array.from({ length: columns }, (_, index) => <DocumentListHead key={index}>
      <Skeleton className="h-3 w-16 motion-reduce:animate-none" />
    </DocumentListHead>)}</TableRow></TableHeader>
    <TableBody>{Array.from({ length: 6 }, (_, row) => <TableRow key={row}>
      {Array.from({ length: columns }, (_, cell) => <TableCell key={cell} className="px-4 py-3">
        {cell === 0 ? <div className="flex items-center gap-3">
          <Skeleton className="h-9 w-9 shrink-0 rounded-full motion-reduce:animate-none" />
          <div className="min-w-0 space-y-2"><Skeleton className="h-4 w-36 motion-reduce:animate-none" /><Skeleton className="h-3 w-20 motion-reduce:animate-none" /></div>
        </div> : <Skeleton className="h-4 w-20 motion-reduce:animate-none" />}
      </TableCell>)}
    </TableRow>)}</TableBody>
  </Table></div>
}