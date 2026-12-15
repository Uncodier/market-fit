"use client"

import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { useState } from "react"
import useSWR from "swr"
import { useLocalization } from "@/app/context/LocalizationContext"
import { Button } from "@/app/components/ui/button"
import { EmptyCard } from "@/app/components/ui/empty-card"
import { Users } from "@/app/components/ui/icons"
import { SearchInput } from "@/app/components/ui/search-input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/components/ui/select"
import { SortDropdown } from "@/app/components/ui/sort-dropdown"
import { StickyHeader } from "@/app/components/ui/sticky-header"
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/app/components/ui/table"
import { DocumentListHead, DocumentListRow, EntityCell, StatusDot, documentListShellClassName } from "@/app/components/documents/document-list"
import LeadsLoading from "../loading"
import { filterDemoClients, getDemoClients } from "../demo-clients"

const statuses = ["all", "new", "contacted", "qualified", "cold", "converted", "lost", "not_qualified"]

export function DemoClientsList({ siteId }: { siteId: string }) {
  const { t } = useLocalization()
  const params = useSearchParams()
  const [query, setQuery] = useState("")
  const [status, setStatus] = useState("all")
  const [segment, setSegment] = useState<string>()
  const [sort, setSort] = useState(params?.get("sort") || "newest")
  const { data, error, isLoading, mutate } = useSWR(["demo-clients", siteId] as const, ([, id]) => getDemoClients(id), {
    keepPreviousData: false, revalidateOnFocus: false,
  })
  const segmentId = segment ?? params?.get("segment_id") ?? "all"
  const rows = filterDemoClients(data?.clients ?? [], { query, status, segmentId: segmentId === "all" ? undefined : segmentId, sort })

  return (
    <div className="flex-1 min-w-0">
      <StickyHeader>
        <div className="flex w-full flex-wrap items-center gap-2">
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger aria-label="Status" className="w-auto"><SelectValue /></SelectTrigger>
            <SelectContent>{statuses.map((value) => <SelectItem key={value} value={value}>
              {value === "all" ? "All statuses" : t(`leads.tabs.${value === "not_qualified" ? "notQualified" : value}`)}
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
        </div>
      </StickyHeader>
      {isLoading ? <LeadsLoading /> : <div className="p-4 lg:p-8">
        {error ? <div role="alert" className="rounded-lg border p-6 text-center">
          <p>Unable to load demo clients</p>
          <Button variant="outline" className="mt-3" onClick={() => void mutate()}>{t("common.retry")}</Button>
        </div> : rows.length === 0 ? (
          <EmptyCard icon={<Users className="h-8 w-8" />} title="No clients found" description="Try a different search or change the filters." />
        ) : (
          <div className={documentListShellClassName()}>
            <Table className="min-w-[520px]">
              <TableHeader><TableRow>
                <DocumentListHead>Client</DocumentListHead>
                <DocumentListHead>Company</DocumentListHead>
                <DocumentListHead>Status</DocumentListHead>
              </TableRow></TableHeader>
              <TableBody>{rows.map((client) => <DocumentListRow key={client.id}>
                <TableCell className="py-3">
                  <Link className="inline-block rounded-sm hover:underline" href={`/leads/${encodeURIComponent(client.id)}`}>
                    <EntityCell name={client.name} secondary={client.email || client.phone || null} />
                  </Link>
                </TableCell>
                <TableCell>{client.company || "—"}</TableCell>
                <TableCell><StatusDot status={client.status} label={t(`leads.tabs.${client.status === "not_qualified" ? "notQualified" : client.status}`)} /></TableCell>
              </DocumentListRow>)}</TableBody>
            </Table>
          </div>
        )}
      </div>}
    </div>
  )
}