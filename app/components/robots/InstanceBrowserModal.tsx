"use client"

import React, { useMemo, useState } from "react"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/app/components/ui/dialog"
import { SearchInput } from "@/app/components/ui/search-input"
import { Tabs, TabsList, TabsTrigger } from "@/app/components/ui/tabs"
import { Button } from "@/app/components/ui/button"
import { SortDropdown } from "@/app/components/ui/sort-dropdown"
import { Archive, ClipboardList, FileText, LayoutGrid, NetworkTree, Workflow } from "@/app/components/ui/icons"
import { useLocalization } from "@/app/context/LocalizationContext"
import { InstanceBrowserTable } from "./instance-browser-table"
import { useInstanceBrowserStats } from "./use-instance-browser-data"
import {
  countInstancesByTab,
  filterAndSortInstances,
  type InstanceFilterTab,
  type InstanceSortBy,
  type RobotInstance,
} from "./instance-browser-model"

interface InstanceBrowserModalProps {
  siteId: string | undefined
  refreshVersion?: number
  isOpen: boolean
  onClose: () => void
  instances: RobotInstance[]
  onSelect: (id: string) => void
  onDelete?: (instance: { id: string; name: string }) => void
  deletingInstanceIds?: Set<string>
}

const TABS: { value: InstanceFilterTab; icon: React.ComponentType<{ className?: string; size?: number }> }[] = [
  { value: "all", icon: LayoutGrid },
  { value: "nodes", icon: NetworkTree },
  { value: "workflows", icon: Workflow },
  { value: "files", icon: FileText },
  { value: "requirements", icon: ClipboardList },
  { value: "archived", icon: Archive },
]

const SORT_OPTIONS: InstanceSortBy[] = ["newest", "oldest", "name_asc", "name_desc", "status"]

export function InstanceBrowserModal({
  siteId,
  refreshVersion,
  isOpen,
  onClose,
  instances,
  onSelect,
  onDelete,
  deletingInstanceIds,
}: InstanceBrowserModalProps) {
  const { t } = useLocalization()
  const [searchQuery, setSearchQuery] = useState("")
  const [activeTab, setActiveTab] = useState<InstanceFilterTab>("all")
  const [sortBy, setSortBy] = useState<InstanceSortBy>("newest")
  const activeSite = isOpen ? siteId : undefined
  const { stats: instanceStats, isLoading: isLoadingStats, error, retry } = useInstanceBrowserStats(activeSite, instances, refreshVersion)

  const tabCounts = useMemo(
    () => countInstancesByTab(instances, instanceStats),
    [instances, instanceStats]
  )
  // A count-dependent tab may still be changing pages as each batch arrives.
  // Avoid enriching a provisional page, but leave base rows usable on failure.
  const waitingForPage = isLoadingStats && tabCounts[activeTab] === undefined

  const filteredInstances = useMemo(
    () => filterAndSortInstances(instances, searchQuery, activeTab, sortBy, instanceStats),
    [instances, searchQuery, activeTab, sortBy, instanceStats]
  )

  const tabLabel = (tab: InstanceFilterTab) => {
    if (tab === "all") return t("robots.browser.tabs.all") || "All"
    if (tab === "nodes") return t("robots.browser.tabs.nodes") || "Nodes"
    if (tab === "workflows") return t("robots.browser.tabs.workflows") || "Workflows"
    if (tab === "files") return t("robots.browser.tabs.files") || "Files"
    if (tab === "requirements") return t("robots.browser.tabs.requirements") || "Requirements"
    return t("robots.browser.tabs.archived") || "Archived"
  }

  const sortLabel = (value: InstanceSortBy) => {
    if (value === "newest") return t("robots.browser.sort.newest") || "Newest"
    if (value === "oldest") return t("robots.browser.sort.oldest") || "Oldest"
    if (value === "name_asc") return t("robots.browser.sort.nameAsc") || "Name (A-Z)"
    if (value === "name_desc") return t("robots.browser.sort.nameDesc") || "Name (Z-A)"
    return t("robots.browser.sort.status") || "Active first"
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="xl" flush className="h-[80vh] sm:max-h-[80vh]">
        <DialogHeader>
          <DialogTitle>{t("robots.browser.title") || "All Makinas"}</DialogTitle>
          <DialogDescription>
            {filteredInstances.length === instances.length
              ? `${instances.length} ${t("robots.browser.instances") || "instances"}`
              : `${filteredInstances.length} ${t("robots.browser.of") || "of"} ${instances.length} ${t("robots.browser.instances") || "instances"}`}
          </DialogDescription>
        </DialogHeader>

        <div className="flex shrink-0 flex-col gap-3 border-b px-6 py-3">
          <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as InstanceFilterTab)} className="min-w-0">
            <TabsList className="h-8 w-full p-0.5 bg-muted/30 rounded-full flex flex-row overflow-x-auto justify-start items-center">
              {TABS.map(({ value, icon: Icon }) => (
                <TabsTrigger
                  key={value}
                  value={value}
                  className="justify-center rounded-full text-xs py-1.5 px-3 data-[state=active]:bg-background data-[state=active]:shadow-sm whitespace-nowrap"
                >
                  <Icon className="h-3 w-3 shrink-0 md:hidden" size={13} />
                  <span>{tabLabel(value)}</span>
                  <span className="tabular-nums text-muted-foreground/70">{tabCounts[value] ?? "—"}</span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          {error && <div role="alert" className="text-sm text-destructive">
            Could not load instance counts. <Button variant="ghost" size="sm" onClick={retry}>{t("common.retry") || "Retry"}</Button>
          </div>}
          <div className="flex items-center gap-2">
            <SearchInput
              value={searchQuery}
              onSearch={setSearchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={t("robots.browser.search") || "Search instances..."}
              className="w-full"
              containerClassName="min-w-0 flex-1"
              alwaysExpanded
            />

            <SortDropdown sortBy={sortBy} setSortBy={setSortBy} title={t("robots.browser.sort.by") || "Sort by"}
              options={SORT_OPTIONS.map(value => ({ value, label: sortLabel(value) }))} />
          </div>
        </div>

        <DialogBody className="p-4">
          <InstanceBrowserTable
            siteId={waitingForPage ? undefined : activeSite}
            refreshVersion={refreshVersion}
            archived={activeTab === "archived"}
            instances={filteredInstances}
            instanceStats={instanceStats}
            isLoadingStats={isLoadingStats}
            onSelect={(id) => {
              onSelect(id)
              onClose()
            }}
            onDelete={onDelete}
            deletingInstanceIds={deletingInstanceIds}
            emptyTitle={t(instances.length ? "robots.browser.empty" : "workspaceEmpty.instances.title")}
            emptyDescription={t(instances.length ? "robots.browser.emptyDesc" : "workspaceEmpty.instances.description")}
            labels={{
              name: t("robots.browser.table.name") || "Name",
              status: t("robots.browser.table.status") || "Status",
              nodes: t("robots.browser.table.nodes") || "Nodes",
              workflows: t("robots.browser.table.workflows") || "Workflows",
              files: t("robots.browser.table.files") || "Files",
              requirements: t("robots.browser.table.requirements") || "Requirements",
              updated: t("robots.browser.table.updated") || "Updated",
              delete: t("robots.browser.delete") || "Delete instance",
              deleting: t("robots.browser.deleting") || "Deleting...",
              retry: t("common.retry") || "Retry",
            }}
          />
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}
