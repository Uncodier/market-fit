"use client"

import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { useMemo, useState } from "react"
import useSWR from "swr"
import { useLocalization } from "@/app/context/LocalizationContext"
import { Button } from "@/app/components/ui/button"
import { EmptyCard } from "@/app/components/ui/empty-card"
import { Users } from "@/app/components/ui/icons"
import { SearchInput } from "@/app/components/ui/search-input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/components/ui/select"
import { SortDropdown } from "@/app/components/ui/sort-dropdown"
import { GroupingSelector } from "@/app/components/ui/grouping-selector"
import { CollectionGroupingBoard } from "@/app/components/ui/collection-grouping-board"
import { ViewSelector, type ViewType } from "@/app/components/view-selector"
import { StickyHeader } from "@/app/components/ui/sticky-header"
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/app/components/ui/table"
import { DocumentListHead, DocumentListRow, EntityCell, StatusDot, documentListShellClassName } from "@/app/components/documents/document-list"
import { LeadsTableSkeleton } from "./LeadsTableSkeleton"
import { filterDemoClients, getDemoClients } from "../demo-clients"
import { useLeadGrouping } from "../hooks/use-lead-grouping"
import type { Lead } from "../types"

const statuses: Lead["status"][] = ["new", "contacted", "qualified", "cold", "converted", "lost", "not_qualified"]

export function DemoClientsList({ siteId }: { siteId: string }) {
  const { t } = useLocalization()
  const params = useSearchParams()
  const [query, setQuery] = useState("")
  const [status, setStatus] = useState("all")
  const [segment, setSegment] = useState<string>()
  const [sort, setSort] = useState(params?.get("sort") || "newest")
  const [view, setView] = useState<ViewType>("table")
  const { data, error, isLoading, mutate } = useSWR(["demo-clients", siteId] as const, ([, id]) => getDemoClients(id), {
    keepPreviousData: false, revalidateOnFocus: false,
  })
  const segmentId = segment ?? params?.get("segment_id") ?? "all"
  const rows = useMemo(() => filterDemoClients(data?.clients ?? [], { query, status, segmentId: segmentId === "all" ? undefined : segmentId, sort }),
    [data, query, status, segmentId, sort])
  const { groups, selector } = useLeadGrouping(rows, data?.segments ?? [], view === "table" ? "none" : "status")
  const statusLabel = (value: string) => t(`leads.tabs.${value === "not_qualified" ? "notQualified" : value}`)
  const clientLink = (client: typeof rows[number]) => (
    <Link className="inline-block max-w-full rounded-sm hover:underline" href={`/leads/${encodeURIComponent(client.id)}`}>
      <EntityCell name={client.name} secondary={client.email || client.phone || null} />
    </Link>
  )

  return (
    <div className="flex-1 min-w-0">
      <StickyHeader>
        <div className="flex w-full flex-wrap items-center gap-2">
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger aria-label="Status" className="w-auto"><SelectValue /></SelectTrigger>
            <SelectContent>{["all", ...statuses].map((value) => <SelectItem key={value} value={value}>
              {value === "all" ? "All statuses" : statusLabel(value)}
            </SelectItem>)}</SelectContent>
          </Select>
          {data && <Select value={segmentId} onValueChange={setSegment}>
            <SelectTrigger aria-label="Segment" className="w-auto"><SelectValue placeholder="Segment" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All segments</SelectItem>
              {data.segments.map(({ id, name }) => <SelectItem key={id} value={id}>{name}</SelectItem>)}
            </SelectContent>
          </Select>}
          <SearchInput placeholder="Search clients" value={query} onChange={(event) => setQuery(event.target.value)} alwaysExpanded containerClassName="ml-auto w-full sm:w-64" />
          <SortDropdown sortBy={sort} setSortBy={setSort} />
          <GroupingSelector {...selector} />
          <ViewSelector currentView={view} onViewChange={setView} />
        </div>
      </StickyHeader>
      {isLoading || (!data && !error) ? <div role="status" aria-label="Loading" aria-busy="true" className="p-4 lg:p-8">
        <LeadsTableSkeleton />
      </div> : <div className="p-4 lg:p-8">
        {error ? <div role="alert" className="rounded-lg border p-6 text-center">
          <p>Unable to load demo clients</p>
          <Button variant="outline" className="mt-3" onClick={() => void mutate()}>{t("common.retry")}</Button>
        </div> : rows.length === 0 ? (
          <EmptyCard icon={<Users className="h-8 w-8" />} title="No clients found" description="Try a different search or change the filters." />
        ) : view === "kanban" ? (
          <CollectionGroupingBoard groups={groups ?? statuses.map(key => ({ key, label: statusLabel(key), rows: rows.filter(row => row.status === key) }))}
            getKey={client => client.id} renderCard={client => <div className="space-y-2 rounded-md border bg-card p-3">
              {clientLink(client)}
              {client.company && <p className="truncate text-xs text-muted-foreground">{client.company}</p>}
              <StatusDot status={client.status} label={statusLabel(client.status)} />
            </div>} />
        ) : (
          <div className={documentListShellClassName()}>
            <Table className="min-w-[520px]">
              <TableHeader><TableRow>
                <DocumentListHead>Client</DocumentListHead>
                <DocumentListHead>Company</DocumentListHead>
                <DocumentListHead>Status</DocumentListHead>
              </TableRow></TableHeader>
              {(groups ?? [{ key: "all", label: "", rows }]).map(group => <TableBody key={group.key} aria-label={group.label || undefined}>
                {groups && <TableRow className="bg-muted/40"><th scope="rowgroup" colSpan={3} className="px-4 py-2 text-left font-medium">{group.label}</th></TableRow>}
                {group.rows.map(client => <DocumentListRow key={client.id}>
                  <TableCell className="py-3">{clientLink(client)}</TableCell>
                  <TableCell>{client.company || "—"}</TableCell>
                  <TableCell><StatusDot status={client.status} label={statusLabel(client.status)} /></TableCell>
                </DocumentListRow>)}
              </TableBody>)}
            </Table>
          </div>
        )}
      </div>}
    </div>
  )
}