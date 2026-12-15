"use client"

import React from "react"
import Image from "next/image"
import { format } from "date-fns"
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/app/components/ui/table"
import { Button } from "@/app/components/ui/button"
import { Skeleton } from "@/app/components/ui/skeleton"
import { EmptyCard } from "@/app/components/ui/empty-card"
import { Bot, Loader, Trash2 } from "@/app/components/ui/icons"
import { Pagination } from "@/app/components/ui/pagination"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/components/ui/select"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/app/components/ui/tooltip"
import {
  DocumentListHead,
  DocumentListRow,
  EntityAvatar,
  StatusDot,
  documentListShellClassName,
} from "@/app/components/documents/document-list"
import { cn } from "@/lib/utils"
import { useInstanceBrowserPage } from "./use-instance-browser-data"
import { useInstanceBrowserPagination } from "./use-instance-browser-pagination"
import {
  getInstanceDisplayName,
  getInstanceStatusKey,
  getInstanceStatusLabel,
  type InstanceStats,
  type RobotInstance,
} from "./instance-browser-model"

interface InstanceBrowserTableProps {
  siteId: string | undefined
  refreshVersion?: number
  archived: boolean
  instances: RobotInstance[]
  instanceStats: Record<string, InstanceStats>
  isLoadingStats: boolean
  onSelect: (id: string) => void
  onDelete?: (instance: { id: string; name: string }) => void
  deletingInstanceIds?: Set<string>
  emptyTitle: string
  emptyDescription: string
  labels: {
    name: string
    status: string
    nodes: string
    workflows: string
    files: string
    requirements: string
    updated: string
    delete: string
    deleting: string
    retry: string
  }
}

function CountCell({ value, loading }: { value?: number; loading: boolean }) {
  if (loading) return <Skeleton className="h-4 w-8" />
  return (
    <span className={cn("text-sm tabular-nums", value ? "font-medium text-foreground" : "text-muted-foreground")}>
      {value ?? "—"}
    </span>
  )
}

function InstanceAvatar({ name, avatarUrl, loading, hasMultiple }: { name: string; avatarUrl?: string | null; loading: boolean; hasMultiple?: boolean }) {
  if (loading) return <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
  
  return (
    <div className="relative shrink-0">
      {avatarUrl ? (
        <Image
          src={avatarUrl}
          alt=""
          width={36}
          height={36}
          unoptimized
          className="h-9 w-9 shrink-0 rounded-full border border-border object-cover bg-muted"
        />
      ) : (
        <EntityAvatar name={name} />
      )}
      {hasMultiple && (
        <div className="absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-background bg-yellow-500" />
      )}
    </div>
  )
}

export function InstanceBrowserTable({
  siteId,
  refreshVersion,
  archived,
  instances,
  instanceStats,
  isLoadingStats,
  onSelect,
  onDelete,
  deletingInstanceIds,
  emptyTitle,
  emptyDescription,
  labels,
}: InstanceBrowserTableProps) {
  const [itemsPerPage, setItemsPerPage] = React.useState(25)
  const { currentPage, totalPages, setCurrentPage, indexOfFirstItem } = useInstanceBrowserPagination(
    instances.map(instance => instance.id), itemsPerPage,
  )
  const paginatedInstances = instances.slice(indexOfFirstItem, indexOfFirstItem + itemsPerPage)

  const page = useInstanceBrowserPage(siteId, paginatedInstances.map(instance => instance.id), archived, refreshVersion)

  if (instances.length === 0) {
    return (
      <EmptyCard
        icon={<Bot className="h-8 w-8 text-muted-foreground" />}
        title={emptyTitle}
        description={emptyDescription}
        variant="fancy"
      />
    )
  }

  return (
    <TooltipProvider delayDuration={200}>
      {page.error && <div role="alert" className="mb-2 text-sm text-destructive">
        Could not load instance details. <Button variant="ghost" size="sm" onClick={page.retry}>{labels.retry}</Button>
      </div>}
      <div className={documentListShellClassName()}>
        <Table className="min-w-[860px]">
          <TableHeader className="sticky top-0 z-10 bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80">
            <TableRow className="hover:bg-transparent">
              <DocumentListHead className="w-[32%] pl-4">{labels.name}</DocumentListHead>
              <DocumentListHead className="w-[14%]">{labels.status}</DocumentListHead>
              <DocumentListHead className="w-[9%]">{labels.nodes}</DocumentListHead>
              <DocumentListHead className="w-[11%]">{labels.workflows}</DocumentListHead>
              <DocumentListHead className="w-[8%]">{labels.files}</DocumentListHead>
              <DocumentListHead className="w-[12%]">{labels.requirements}</DocumentListHead>
              <DocumentListHead className="w-[10%]">{labels.updated}</DocumentListHead>
              <DocumentListHead className="w-[48px]" align="right" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {paginatedInstances.map((instance) => {
              const displayName = getInstanceDisplayName(instance)
              const detail = page.details[instance.id]
              const stats = archived ? detail?.stats : instanceStats[instance.id]
              const previewLoading = page.isLoading && !detail
              const statsLoading = archived ? page.isLoading : isLoadingStats
              const preview = detail?.preview
              const statusKey = getInstanceStatusKey(instance.status)
              const updatedAt = instance.updated_at || instance.created_at
              const updatedDate = updatedAt ? new Date(updatedAt) : null
              const updatedValid = updatedDate && !isNaN(updatedDate.getTime())
              const isDeleting = deletingInstanceIds?.has(instance.id) ?? false
              const isRunning = ["running", "active"].includes(instance.status || "")

              return (
                <DocumentListRow
                  key={instance.id}
                  onClick={() => onSelect(instance.id)}
                  accent="none"
                  className={isRunning ? "bg-emerald-500/5" : undefined}
                >
                  <TableCell className="py-3.5">
                    <div className="flex min-w-0 items-center gap-3 pl-4">
                      <InstanceAvatar 
                        name={displayName} 
                        avatarUrl={detail?.avatarUrl}
                        loading={previewLoading}
                        hasMultiple={((stats?.nodes ?? 0) > 1) || ((stats?.workflows ?? 0) > 1)}
                      />
                      <div className="min-w-0 space-y-0.5">
                        <p className="truncate text-sm font-medium leading-tight text-foreground" title={displayName}>
                          {displayName}
                        </p>
                        {previewLoading ? (
                          <Skeleton className="h-3 w-40" />
                        ) : preview ? (
                          <p className="truncate text-[11px] leading-tight text-muted-foreground/80" title={preview}>
                            {preview}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="py-3.5">
                    <StatusDot status={statusKey} label={getInstanceStatusLabel(instance.status)} />
                  </TableCell>
                  <TableCell className="py-3.5">
                    <CountCell value={stats?.nodes} loading={statsLoading && stats?.nodes === undefined} />
                  </TableCell>
                  <TableCell className="py-3.5">
                    <CountCell value={stats?.workflows} loading={statsLoading && stats?.workflows === undefined} />
                  </TableCell>
                  <TableCell className="py-3.5">
                    <CountCell value={stats?.assets} loading={statsLoading && stats?.assets === undefined} />
                  </TableCell>
                  <TableCell className="py-3.5">
                    <CountCell value={stats?.requirements} loading={statsLoading && stats?.requirements === undefined} />
                  </TableCell>
                  <TableCell className="py-3.5">
                    <span className="text-sm text-muted-foreground whitespace-nowrap">
                      {updatedValid ? format(updatedDate, "MMM d, yyyy") : "—"}
                    </span>
                  </TableCell>
                  <TableCell className="py-3.5 text-right" onClick={(event) => event.stopPropagation()}>
                    {onDelete ? (
                      <div className="flex justify-end pr-2 opacity-100 md:opacity-0 transition-opacity group-hover:opacity-100">
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-muted-foreground hover:text-destructive"
                              disabled={isDeleting}
                              aria-label={isDeleting ? labels.deleting : labels.delete}
                              onClick={() => onDelete({ id: instance.id, name: displayName })}
                            >
                              {isDeleting ? <Loader className="h-4 w-4" size={16} /> : <Trash2 className="h-4 w-4" />}
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>{isDeleting ? labels.deleting : labels.delete}</TooltipContent>
                        </Tooltip>
                      </div>
                    ) : null}
                  </TableCell>
                </DocumentListRow>
              )
            })}
          </TableBody>
        </Table>
        <div className="flex flex-col items-center justify-between gap-4 border-t border-border/60 px-4 py-3 sm:flex-row">
          <div className="flex items-center gap-3">
            <p className="text-xs text-muted-foreground">
              Showing <span className="font-medium text-foreground">{indexOfFirstItem + 1}</span>
              {" – "}
              <span className="font-medium text-foreground">
                {Math.min(indexOfFirstItem + itemsPerPage, instances.length)}
              </span>
              {" of "}
              <span className="font-medium text-foreground">{instances.length}</span> instances
            </p>
            <Select
              value={itemsPerPage.toString()}
              onValueChange={(value) => {
                setItemsPerPage(Number(value))
                setCurrentPage(1)
              }}
            >
              <SelectTrigger className="h-8 w-[70px]">
                <SelectValue placeholder={itemsPerPage.toString()} />
              </SelectTrigger>
              <SelectContent side="top">
                {[25, 50, 100].map((value) => (
                  <SelectItem key={value} value={value.toString()}>
                    {value}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Pagination currentPage={currentPage} totalPages={totalPages} onPageChange={setCurrentPage} />
        </div>
      </div>
    </TooltipProvider>
  )
}
