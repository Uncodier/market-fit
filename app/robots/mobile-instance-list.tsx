"use client"

import { useMemo, useRef, useState } from "react"
import Image from "next/image"
import { Button } from "@/app/components/ui/button"
import { SearchInput } from "@/app/components/ui/search-input"
import { Pagination } from "@/app/components/ui/pagination"
import { Skeleton } from "@/app/components/ui/skeleton"
import { EmptyState } from "@/app/components/ui/empty-state"
import { ChevronRight, MoreVertical, Plus, Workflow } from "@/app/components/ui/icons"
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/app/components/ui/dropdown-menu"
import { InstanceEditMenuItems } from "@/app/components/robots/InstanceTabMenu"
import { useRobots } from "@/app/context/RobotsContext"
import { getInstanceStatusLabel, normalizeSearch } from "@/app/components/robots/instance-browser-model"
import { useInstanceBrowserPagination } from "@/app/components/robots/use-instance-browser-pagination"
import { resolveRobotAvatar, useRobotTabPreviews } from "@/app/components/robots/use-robot-tab-previews"
import { sortRobotInstances } from "@/lib/navigation/robots-instance"
import type { useWorkspaceTabs } from "./use-workspace-tabs"
import styles from "./mobile-instance-screens.module.css"

type Props = Pick<ReturnType<typeof useWorkspaceTabs>,
  "tabInstances" | "refreshCount" | "isSiteContextReady" | "isLoadingRobots" | "t" |
  "handleCreateNewInstance" | "refreshRobots" | "currentSite" | "setInstanceDialog">
  & { onSelect: (id: string) => void }

const PAGE_SIZE = 10

export function MobileInstanceList({ tabInstances, refreshCount, isSiteContextReady, isLoadingRobots,
  t, handleCreateNewInstance, refreshRobots, currentSite, onSelect, setInstanceDialog }: Props) {
  const { error } = useRobots()
  const [search, setSearch] = useState("")
  const [creating, setCreating] = useState(false)
  const [creationError, setCreationError] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const sorted = useMemo(() => sortRobotInstances(tabInstances), [tabInstances])
  const query = normalizeSearch(search)
  const instances = useMemo(() => sorted.filter(instance =>
    normalizeSearch(instance.requirement_title || instance.name || instance.id).includes(query)), [sorted, query])
  const { currentPage, totalPages, setCurrentPage, indexOfFirstItem } = useInstanceBrowserPagination(instances.map(row => row.id), PAGE_SIZE)
  const page = instances.slice(indexOfFirstItem, indexOfFirstItem + PAGE_SIZE)
  const { rows, error: previewError, retry } = useRobotTabPreviews(
    isSiteContextReady && !error ? currentSite?.id : undefined, page.map(row => row.id), 'avatar', refreshCount,
  )

  async function createInstance() {
    if (creating) return
    setCreating(true)
    setCreationError(false)
    try { await handleCreateNewInstance() } catch { setCreationError(true) } finally { setCreating(false) }
  }

  return (
    <section aria-label="Instances" className={`${styles.list} absolute inset-x-0 bottom-0 top-[var(--topbar-height,64px)] flex min-h-0 flex-col bg-background md:hidden`}>
      <div className="flex items-center gap-3 border-b border-border/50 px-4 py-3">
        <h2 className="sr-only">Instances</h2>
        <SearchInput value={search} onChange={(event) => setSearch(event.target.value)}
          placeholder={t("robots.browser.search")} alwaysExpanded containerClassName="min-w-0 flex-1" />
        <Button variant="secondary" size="icon" className="shrink-0 rounded-full" aria-label="Create new agent"
          disabled={creating || !currentSite} onClick={createInstance}><Plus size={20} /></Button>
      </div>
      <div ref={listRef} className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain pb-[var(--workspace-dock-space,0px)]">
        {creationError && <p role="alert" className="p-4 text-sm text-destructive">Could not create an instance. Please try again.</p>}
        {previewError && <div role="status" className="flex items-center gap-2 px-4 py-2 text-sm">
          Instance previews are unavailable. <Button variant="ghost" size="sm" onClick={retry}>Retry</Button>
        </div>}
        {error ? (
          <div role="alert" className="space-y-3 p-6 text-sm">
            <p>Could not load instances.</p>
            <Button variant="outline" onClick={() => void refreshRobots(currentSite?.id)}>Try again</Button>
          </div>
        ) : isLoadingRobots && !tabInstances.length ? (
          <div role="status" aria-label="Loading instances" className="space-y-4 p-4">
            {[0, 1, 2, 3].map((key) => <Skeleton key={key} className="h-16 w-full rounded-xl" />)}
          </div>
        ) : !instances.length ? (
          <EmptyState variant="fancy" icon={<Workflow />} className="flex-1"
            title={t(tabInstances.length ? 'robots.browser.empty' : 'workspaceEmpty.instances.title')}
            description={t(tabInstances.length ? 'robots.browser.emptyDesc' : 'workspaceEmpty.instances.description')} />
        ) : (
          <ul className="divide-y divide-border/40">
            {page.map((instance) => {
              const name = instance.requirement_title || instance.name || `ag-${instance.id.slice(-4)}`
              const avatar = resolveRobotAvatar(rows[instance.id]?.avatar_path ?? null)
              return (
                <li key={instance.id} className="flex items-center pr-2">
                  <button type="button" onClick={() => onSelect(instance.id)}
                    className="flex w-full items-center gap-3 px-4 py-4 text-left hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent text-lg font-medium text-accent-foreground" aria-hidden="true">
                      {avatar ? <Image src={avatar} alt="" width={48} height={48} className="h-full w-full object-cover" /> : name.charAt(0).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{name}</span>
                      <span className="mt-1 block text-xs text-muted-foreground">{getInstanceStatusLabel(instance.status)}</span>
                    </span>
                    <ChevronRight size={18} className="text-muted-foreground" />
                  </button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" variant="ghost" size="icon" aria-label={`Actions for ${name}`}><MoreVertical size={16} /></Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <InstanceEditMenuItems
                        onSettings={() => setInstanceDialog({ mode: "settings", id: instance.id })}
                        onRename={instance.requirement_title ? undefined : () => setInstanceDialog({ mode: "rename", id: instance.id })}
                      />
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              )
            })}
          </ul>
        )}
        {!error && totalPages > 1 && <Pagination className="justify-center p-3" maxVisiblePages={3}
          currentPage={currentPage} totalPages={totalPages} onPageChange={next => {
            setCurrentPage(next)
            if (listRef.current) listRef.current.scrollTop = 0
          }} />}
      </div>
    </section>
  )
}