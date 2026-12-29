import { useCallback, useEffect, useMemo } from "react"
import { cn } from "@/lib/utils"
import { Button } from "@/app/components/ui/button"
import { Input } from "@/app/components/ui/input"
import { Card } from "@/app/components/ui/card"
import { EmptyState } from "@/app/components/ui/empty-state"
import { useLocalization } from "@/app/context/LocalizationContext"
import { collectionEmptyCopy } from "@/app/components/commerce/collection-empty-copy"
import { Skeleton } from "@/app/components/ui/skeleton"
import { Pagination } from "@/app/components/ui/pagination"
import { useBusinessCopy } from './business-copy'
import { FinderFrame } from './finder-frame'
import { ToolbarSelectionCount } from "@/app/components/ui/toolbar-selection-count"
import { Search, ChevronLeft, Loader } from "@/app/components/ui/icons"
import { DEFAULT_PAGE_SIZE } from "./finder-request-types"
import type { PeopleWorkspace } from "./use-people-workspace"
import { PeopleResultsTable } from "./people-results-table"
import { useSavedListMembers } from "./use-saved-list-members"
import { usePeopleResultGroups } from "./use-people-result-groups"
import { SAVED_LIST_PAGE_SIZE } from "./saved-list-types"
import { SavedListBreadcrumb } from "./saved-list-breadcrumb"
import { SavedListStatus } from "./saved-list-status"
export function PeopleResultsView({ workspace }: { workspace: PeopleWorkspace }) {
  const { locale } = useLocalization()
  const copy = useBusinessCopy()
  const es = locale === 'es'
  const emptyCopy = collectionEmptyCopy(locale)
  const {
    isArtifact,
    t,
    setIsSidebarCollapsed,
    setShowResultsOnMobile,
    pageJump,
    setPageJump,
    selectedPersonIds,
    isEnriching,
    openEnrichConfirmation,
    selectionLists,
  } = workspace
  const openList = workspace.selectedList?.siteId === workspace.currentSite?.id ? workspace.selectedList : null
  const saved = useSavedListMembers(openList)
  const selectedList = workspace.showingSavedSearch ? null : openList
  const autoRun = Boolean(selectedList?.query && saved.snapshot?.total === 0)
  const { runSavedSearch } = workspace
  useEffect(() => {
    if (autoRun) runSavedSearch()
  }, [autoRun, runSavedSearch])
  const listName = openList && (workspace.availableIcps?.find(list => list.id === openList.id)?.name || saved.snapshot?.name || 'Saved list')
  useEffect(() => {
    if (!listName) return
    const update = (name: string | null) => window.dispatchEvent(new CustomEvent('people:list-breadcrumb', { detail: name }))
    update(listName)
    return () => { update(null) }
  }, [listName])
  const savedResults = useMemo(() => saved.snapshot?.members.map(member => member.result) ?? [], [saved.snapshot])
  const savedGroups = usePeopleResultGroups({ searchResults: savedResults, setExpandedGroups: workspace.setExpandedGroups })
  const processingByPerson = useMemo(() => selectedList ? new Map(saved.snapshot?.members.map(member => [member.personId, member])) : undefined,
    [selectedList, saved.snapshot])
  const currentPage = selectedList ? saved.page : workspace.currentPage
  const itemsPerPage = selectedList ? SAVED_LIST_PAGE_SIZE : DEFAULT_PAGE_SIZE
  const searchResults = selectedList ? savedResults : workspace.searchResults
  const totalResults = selectedList ? saved.snapshot?.total ?? 0 : workspace.totalRecords
  const totalPages = Math.max(1, Math.ceil(totalResults / itemsPerPage))
  const offset = (currentPage - 1) * itemsPerPage
  const unit = selectedList ? t('people.table.pagination.people') || 'people' : es ? 'registros' : 'records'
  const loading = selectedList ? saved.loading || autoRun : workspace.loading
  const onPageChange = (page: number) => {
    if (selectedList) {
      if (page === currentPage) return
      workspace.resetResultSelection()
      saved.onPageChange(page)
    } else workspace.onPageChange(page)
  }
  const isEmptyView = !openList && workspace.isEmptyView && !workspace.error
  const hasCompletedSearch = workspace.status === "success"
  const tableWorkspace = selectedList ? { ...workspace, groupedResults: savedGroups.groupedResults,
    toggleGroup: savedGroups.toggleGroup, error: saved.error } : workspace
  const { setSelectedList, resetResultSelection, setPeopleTab } = workspace
  const closeList = useCallback(() => {
    setSelectedList(null)
    resetResultSelection()
    setPeopleTab('saved')
    setIsSidebarCollapsed(false)
    setShowResultsOnMobile(false)
  }, [setSelectedList, resetResultSelection, setPeopleTab, setIsSidebarCollapsed, setShowResultsOnMobile])
  useEffect(() => {
    if (!openList || isArtifact) return
    window.addEventListener('people:return-to-search', closeList)
    return () => window.removeEventListener('people:return-to-search', closeList)
  }, [openList, isArtifact, closeList])
  return <FinderFrame workspace={workspace} toolbar={
                <div className="flex min-w-max items-center justify-between">
                  <div className="flex shrink-0 items-center gap-2">
                  {isArtifact && listName && <SavedListBreadcrumb root={t('people.tabs.saved') || 'Saved lists'} name={listName} onReturn={closeList} />}
                  {!openList && <Button
                    variant="ghost"
                    size="sm"
                    className="flex items-center gap-1.5 text-sm md:!hidden"
                    onClick={() => setShowResultsOnMobile(false)}
                  >
                    <ChevronLeft className="h-4 w-4" />
                    {copy.back}
                  </Button>}
                  {selectedPersonIds.length > 0 && <ToolbarSelectionCount>
                    {t('people.selectionCount', { count: selectedPersonIds.length })}
                  </ToolbarSelectionCount>}
                </div>
                <div className="flex items-center gap-2" data-toolbar-icon-actions="off">
                  <Button variant="secondary" className="h-9 gap-2 px-4"
                    onClick={() => selectionLists.open('add')}
                    disabled={!selectedPersonIds.length || loading || saved.identityChanged || selectionLists.pending || isEnriching}>
                    {copy.add}
                  </Button>
                  <Button variant="secondary" className="h-9 gap-2 px-4"
                    onClick={() => selectionLists.open('create')}
                    disabled={!selectedPersonIds.length || loading || saved.identityChanged || selectionLists.pending || isEnriching}>
                    {copy.create}
                  </Button>
                  <Button
                    variant="secondary"
                    className="h-9 gap-2 px-4"
                    disabled={selectedPersonIds.length === 0 || loading || saved.identityChanged || isEnriching || selectionLists.pending}
                    onClick={openEnrichConfirmation}
                  >
                    {isEnriching && <Loader className="h-4 w-4" />}
                    {isEnriching ? (es ? 'Enriqueciendo…' : 'Enriching...') : copy.enrich}
                  </Button>
                </div>
              </div>
  }>
        <div className={cn("flex-1 min-h-0 min-w-0 w-full relative pt-[var(--workspace-header-height)] flex flex-col bg-muted/30 transition-colors duration-300 ease-in-out", isEmptyView ? "overflow-visible" : "overflow-y-auto")} style={isEmptyView ? { height: 'calc(100vh - var(--topbar-height, 64px) - 71px)' } : undefined}>
          <div
            className={cn("transition-all duration-300 ease-in-out flex-1 flex min-w-0 flex-col", isEmptyView ? "min-h-full" : "min-h-[420px] p-3 md:p-8")}
          >
            {isEmptyView ? (
              <EmptyState
                variant="fancy"
                icon={<Search />}
                title={hasCompletedSearch ? emptyCopy.peopleNoMatches : emptyCopy.peopleTitle}
                description={hasCompletedSearch ? emptyCopy.tryFilters : emptyCopy.people}
                className="min-h-full"
              />
            ) : (
            <Card className="flex min-h-0 min-w-0 flex-col overflow-auto">
              {selectedList && saved.snapshot && <div className="shrink-0 space-y-3 rounded-t-[inherit] border-b bg-muted/20 px-4 py-3 sm:px-6">
                <SavedListStatus snapshot={saved.snapshot} t={t} />
                {selectedList.query && !autoRun && <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" size="sm" onClick={workspace.runSavedSearch}>{es ? 'Ejecutar búsqueda guardada' : 'Run saved search'}</Button>
                  <span className="text-xs text-muted-foreground">Runs the original filters and may use search credits.</span>
                </div>}
              </div>}
              <div className="flex min-h-0 min-w-0 flex-col overflow-auto">
                  {loading ? (
                    <>
                      <div className="divide-y">
                        {Array.from({ length: 10 }).map((_, i) => (
                          <div key={i} className="flex items-center px-6 py-3 gap-4">
                            <Skeleton className="h-8 w-8 rounded-full" />
                            <Skeleton className="h-4 flex-1" />
                            <Skeleton className="h-4 w-40" />
                            <Skeleton className="h-4 w-64" />
                            <Skeleton className="h-4 w-40" />
                            <Skeleton className="h-4 w-24" />
                          </div>
                        ))}
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-4 py-3 border-t">
                        <div className="flex items-center gap-4">
                          <Skeleton className="h-4 w-72" />
                        </div>
                        <div className="flex items-center gap-2">
                          <Skeleton className="h-8 w-8 rounded-md" />
                          {Array.from({ length: 5 }).map((_, i) => (
                            <Skeleton key={i} className="h-8 w-8 rounded-md" />
                          ))}
                          <Skeleton className="h-8 w-8 rounded-md" />
                        </div>
                      </div>
                    </>
                  ) : workspace.showingSavedSearch && !totalResults ? <div className="p-6 text-sm" role={workspace.error ? 'alert' : 'status'}>
                    {workspace.error || 'No people match this saved search.'}
                  </div> : !selectedList && workspace.error ? <div role="alert" className="p-6 text-sm text-destructive">
                    {workspace.error}
                  </div> : selectedList && saved.error ? <div role="alert" className="p-6 space-y-3">
                    <p>{saved.error}</p>
                    {!saved.identityChanged && <div className="flex flex-wrap gap-2">
                      <Button variant="outline" onClick={saved.refresh}>{copy.retry}</Button>
                      {currentPage > 1 && <Button variant="ghost" onClick={() => onPageChange(1)}>{es ? 'Volver a la primera página' : 'Return to first page'}</Button>}
                    </div>}
                  </div> : selectedList && searchResults.length === 0 ? <div className="p-6 text-sm text-muted-foreground">
                    {totalResults && currentPage > 1 ? <Button variant="outline" onClick={() => onPageChange(1)}>{es ? 'Volver a la primera página' : 'Return to first page'}</Button> : 'No selected people in this list.'}
                  </div> : (
                    <>
                {searchResults.length ? <PeopleResultsTable workspace={tableWorkspace} processingByPerson={processingByPerson} />
                  : <p className="p-4 text-sm text-muted-foreground">{copy.noNew}</p>}

                <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-4 py-3 border-t">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <p role="status" className="text-sm text-muted-foreground">
                      {searchResults.length > 0 && <>
                        {es ? 'Mostrando' : 'Showing'} <span className="font-medium">{(offset + 1).toLocaleString(locale)}</span>{' '}
                        {t('people.table.pagination.to') || 'to'} <span className="font-medium">{Math.min(offset + searchResults.length, totalResults).toLocaleString(locale)}</span>{' '}
                        {t('people.table.pagination.of') || 'of'}{' '}
                      </>}
                      <span className="font-medium">{totalResults.toLocaleString(locale)}</span> {unit}
                      {!selectedList && workspace.totalResults !== totalResults && <> · {workspace.totalResults.toLocaleString(locale)} {t('people.table.pagination.people') || 'people'}</>}
                    </p>
                    <span className="text-sm">{copy.page} {currentPage} / {totalPages}</span>
                  </div>
                        <div className="flex min-w-0 flex-wrap items-center gap-3 overflow-x-auto">
                          <Pagination currentPage={currentPage} totalPages={totalPages} onPageChange={onPageChange} disabled={loading} />
                          <div className="flex items-center gap-2">
                            <Input
                              type="number"
                              inputMode="numeric"
                              min={1}
                              max={totalPages}
                              placeholder={es ? 'Ir a' : 'Go to'}
                              className="h-8 w-[88px]"
                              value={pageJump}
                              onChange={(e) => setPageJump(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  const value = Number(pageJump)
                                  const next = Math.min(Math.max(1, Number.isFinite(value) ? Math.trunc(value) : 1), totalPages)
                                  onPageChange(next)
                                  setPageJump('')
                                }
                              }}
                              aria-label={es ? 'Ir a la página' : 'Go to page'}
                            />
                            <Button
                              variant="outline"
                              className="h-8"
                              onClick={() => {
                                const value = Number(pageJump)
                                const next = Math.min(Math.max(1, Number.isFinite(value) ? Math.trunc(value) : 1), totalPages)
                                onPageChange(next)
                                setPageJump('')
                              }}
                            >
                              {es ? 'Ir' : 'Go'}
                            </Button>
                          </div>
                        </div>
                </div>
                    </>
                  )}
              </div>
            </Card>
            )}
          </div>
        </div>
  </FinderFrame>
}
