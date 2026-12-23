"use client"

import { usePreviewHandoff } from '@/app/workspace-preview/preview-handoff'
import { TopBarListState } from "@/app/components/navigation/topbar-primary-actions"
import { useState, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef } from "react"
import { useRouter , useSearchParams} from "next/navigation"
import { useSite } from "@/app/context/SiteContext"
import { useLayout } from "@/app/context/LayoutContext"
import { useIsMobile } from "@/app/hooks/use-mobile-view"
import { useAutoCollapseSidebar } from "@/app/hooks/use-auto-collapse-sidebar"
import { cn } from "@/lib/utils"
import { Button } from "@/app/components/ui/button"
import { RecordCategoryDocumentHeader } from "./components/RecordCategoryDocumentHeader"
import { RecordsEmptyState } from "./components/RecordsEmptyState"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/components/ui/select"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/app/components/ui/dialog"
import { Loader } from "@/app/components/ui/icons"
import { matchesRecordListFilter, recordListPage, type RecordDateRange } from "./lib/list-filter"
import type { ValidatedTemplateField } from "./lib/template-validation"
import { openRecordFromView, recordHref, type OpenRecordFromView } from "./lib/record-navigation"
import { getTableRecordOrder, RECORD_GROUP_DEFAULTS } from "./lib/table-record-order"
import { recordGroupingFields } from "./lib/record-grouping-fields"
import { useCollectionGrouping } from "@/app/hooks/use-collection-grouping"
import { useKanbanEditAccess } from "@/app/hooks/use-kanban-edit-access"
import { groupCollection } from "@/lib/collections/grouping"
import { useRecordsBulkActions } from "./hooks/useRecordsBulkActions"
import { useRecordsData } from "./hooks/useRecordsData"
import { RecordsToolbar } from "./components/RecordsToolbar"
import { RecordsPageHeader } from "./components/RecordsPageHeader"
import { RecordsSidebar, type RecordsSidebarProps, type TrashQuickAction } from "./components/RecordsSidebar"
import { RecordsMobileCategories } from "./components/RecordsMobileCategories"
import { RecordsBulkToolbar } from "./components/RecordsBulkToolbar"
import { RecordsTrashDialog } from "./components/RecordsTrashDialog"
import { CategoryMarkdownToolbar } from "./components/CategoryMarkdown"
import { CategoryBlockComposer } from "./components/CategoryBlockComposer"
import { CategoryHeaderChrome } from "./components/CategoryHeaderChrome"
import { useCategoryMarkdownEditor } from "./hooks/useCategoryMarkdownEditor"
import { useOptionalPermissions } from "@/app/context/PermissionContext"
import { isKnownDemoSite } from "@/lib/demo-data/registry"
import { isDemoModeActive, isRealSiteId } from "@/lib/demo-utils"
import { demoRecordsReadOnly } from "@/lib/demo-data/records"

// Import the new specific Record views
import { RECORDS_TABLE_PAGE_SIZES, RecordsTable } from "./components/RecordsTable"
import { RecordsKanban, RecordsKanbanSkeleton } from "./components/RecordsKanban"
import { RecordsCalendar, RecordsCalendarSkeleton } from "./components/RecordsCalendar"
import { RecordsTableSkeleton } from "./components/RecordsTableSkeleton"
import { recordsTableViewportClassName } from "./components/records-table-layout"
import { RecordsCollectionPane } from "./components/RecordsCollectionPane"
import { RecordsGraph } from "./components/RecordsGraph"

import { CategoryTemplateEditor } from "./components/CategoryTemplateEditor"
import { createRecordCategory, updateRecordCategory, RecordCategory, createRecord } from "./actions"
import { toast } from "sonner"
import { useLocalization } from "@/app/context/LocalizationContext"

function setSelectedCategory(id: string) {
  const url = new URL(window.location.href)
  if (id === "all") url.searchParams.delete("category")
  else url.searchParams.set("category", id)
  window.history.replaceState(null, "", url)
}

export default function RecordsPage() {
  const { currentSite, requestScope } = useSite()
  // A previous account's RLS snapshot and bulk selection must never survive a
  // same-workspace account switch (including an in-flight list response).
  return <RecordsWorkspace key={`${currentSite?.id}:${requestScope?.actorId}`} />
}

function RecordsWorkspace() {
  const searchParams = useSearchParams()
  const urlSort = searchParams ? searchParams.get('sort') : null
  const defaultSort = urlSort === 'updated_at' ? 'updated_at' : (urlSort === 'created_at' || urlSort === 'newest' ? 'newest' : (urlSort === 'oldest' ? 'oldest' : (urlSort === 'title_asc' ? 'title_asc' : (urlSort === 'title_desc' ? 'title_desc' : 'newest'))))

  const { t } = useLocalization()
  const router = useRouter()
  const { currentSite } = useSite()
  const isDemo = isKnownDemoSite(currentSite?.id)
  const permissions = useOptionalPermissions()
  const { sidebarWidth, isLayoutCollapsed } = useLayout()
  const isMobile = useIsMobile()
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useAutoCollapseSidebar()

  const { categories, records, isLoading, error: loadError, refreshData, saveRecordProperty, addTableProperty,
    saveCategoryMarkdown, saveCategoryAppearance, reorderCategories, reparentCategory } = useRecordsData(currentSite?.id)
  
  const activeCategory = categories.find(category => category.id === searchParams?.get("category"))
  const selectedCategory = activeCategory?.id ?? "all"
  const [selectedRelation, setSelectedRelation] = useState<{ fieldName: string, targetId: string } | null>(null)
  const [recordSearchQuery, setRecordSearchQuery] = useState("")
  const [viewType, setViewType] = useState<"table" | "kanban" | "calendar" | "graph">("table")
  const scrollport = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { if (scrollport.current) scrollport.current.scrollTop = 0 }, [currentSite?.id, selectedCategory, viewType])
  const [sortBy, setSortBy] = useState<"newest" | "oldest" | "title_asc" | "title_desc" | "updated_at">(defaultSort)
  const [dateRange, setDateRange] = useState<RecordDateRange>(null)
  const [currentPage, setCurrentPage] = useState(1)
  const [itemsPerPage, setItemsPerPage] = useState<number>(RECORDS_TABLE_PAGE_SIZES[0])
  const { selectedRecords, setSelectedRecords, isBulkActionLoading, handleBulkDelete,
    handleBulkStatusChange, handleBulkCategoryChange, updateLoadedRecord } = useRecordsBulkActions(records, refreshData)
  const [isCategorySelectOpen, setIsCategorySelectOpen] = useState(false)
  const [categoryToCreateIn, setCategoryToCreateIn] = useState<string>("")
  const [isCreatingRecord, setIsCreatingRecord] = useState(false)
  const creatingRecord = useRef(false)
  const [trash, setTrash] = useState<{ siteId: string; action?: TrashQuickAction } | null>(null)

  const [isEditorOpen, setIsEditorOpen] = useState(false)
  const [editingCategory, setEditingCategory] = useState<RecordCategory | null>(null)
  const [editingFieldId, setEditingFieldId] = useState<string>()
  const linkedField = searchParams?.get("property")
  const canOpenLinkedField = !!(linkedField && activeCategory && !isLoading && !loadError && !isDemo &&
    currentSite?.id === activeCategory.site_id && permissions?.siteId === activeCategory.site_id &&
    permissions.capabilities?.update === true && !permissions.verificationIssue &&
    activeCategory.template_fields?.some(field => !field.hidden && field.id === linkedField))
  if (canOpenLinkedField && activeCategory && linkedField &&
    (!isEditorOpen || editingCategory?.id !== activeCategory.id || editingFieldId !== linkedField)) {
    setEditingCategory(activeCategory)
    setEditingFieldId(linkedField)
    setIsEditorOpen(true)
  }
  useEffect(() => {
    if (!canOpenLinkedField) return
    const url = new URL(window.location.href)
    if (url.searchParams.get("property") !== linkedField || url.searchParams.get("category") !== activeCategory?.id) return
    url.searchParams.delete("property")
    window.history.replaceState(window.history.state, "", url)
  }, [activeCategory?.id, canOpenLinkedField, linkedField])

  const sidebarLeft = `${isMobile ? 0 : sidebarWidth}px`
  const filteredRecords = useMemo(() => records.filter(r => matchesRecordListFilter(r, {
    categoryId: selectedCategory, relation: selectedRelation, search: recordSearchQuery, dateRange,
  })).sort((a, b) => {
    const dateA = new Date(a.created_at || 0).getTime();
    const dateB = new Date(b.created_at || 0).getTime();
    const updateA = new Date(a.updated_at || a.created_at || 0).getTime();
    const updateB = new Date(b.updated_at || b.created_at || 0).getTime();
    
    if (sortBy === "newest") return dateB - dateA
    if (sortBy === "oldest") return dateA - dateB
    if (sortBy === "updated_at") return updateB - updateA
    if (sortBy === "title_asc") return a.title.localeCompare(b.title)
    if (sortBy === "title_desc") return b.title.localeCompare(a.title)
    return 0
  }), [records, selectedCategory, selectedRelation, recordSearchQuery, dateRange, sortBy])
  const canEditBoard = useKanbanEditAccess(currentSite?.id)
  const boardSave = canEditBoard ? saveRecordProperty : undefined
  const candidates = useMemo(() => recordGroupingFields(activeCategory, t, boardSave), [activeCategory, t, boardSave])
  const grouping = useCollectionGrouping(filteredRecords, candidates, RECORD_GROUP_DEFAULTS)
  const groupBy = grouping.field ?? RECORD_GROUP_DEFAULTS.find(key => key === grouping.value) ?? 'status'
  const tableOrder = useMemo(() => viewType === 'table' && grouping.field
    ? groupCollection(filteredRecords, grouping.field).flatMap(group => group.rows) : filteredRecords,
    [filteredRecords, grouping.field, viewType])
  const visiblePage = recordListPage(currentPage, filteredRecords.length, itemsPerPage)
  const canAddRow = isRealSiteId(currentSite?.id) && !isDemo && !isDemoModeActive() && permissions?.siteId === currentSite?.id &&
    permissions?.capabilities?.insert === true && !permissions.capabilitiesPending && !permissions.verificationIssue
  const canEditNotes = !!activeCategory && canEditBoard && currentSite?.id === activeCategory.site_id && !isDemo
  const notesEditor = useCategoryMarkdownEditor(
    !isLoading && !loadError ? activeCategory : undefined, canEditNotes, saveCategoryMarkdown,
  )
  const recordsTitle = t("records.title") || "Records"
  const categoryTitle = activeCategory?.name
  useEffect(() => {
    const publish = (category?: string) => window.dispatchEvent(new CustomEvent("breadcrumb:update", {
      detail: { title: category || recordsTitle, path: "/records", section: "Operations", parentTitle: category ? recordsTitle : undefined },
    }))
    document.title = `${categoryTitle || recordsTitle} | Market Fit`
    publish(categoryTitle)
    return () => { document.title = "Market Fit"; publish() }
  }, [categoryTitle, recordsTitle])
  useEffect(() => {
    const resetCategory = () => {
      setSelectedCategory("all")
      setSelectedRelation(null)
      setCurrentPage(1)
    }
    window.addEventListener("records:return-to-all", resetCategory)
    return () => window.removeEventListener("records:return-to-all", resetCategory)
  }, [])
  const viewTableCategory = (category: RecordCategory) => {
    setSelectedCategory(category.id)
    setSelectedRelation(null)
    setCurrentPage(1)
  }
  const clearRecordFilters = () => {
    setSelectedRelation(null); setRecordSearchQuery(""); setDateRange(null); setCurrentPage(1)
  }
  const heading = activeCategory && <RecordCategoryDocumentHeader category={activeCategory} categories={categories}
    tools={<CategoryHeaderChrome key={`${activeCategory.site_id}:${activeCategory.id}`} category={activeCategory} canEdit={canEditNotes}
      grantsDisabled={!!notesEditor.current && (notesEditor.current.draft !== (activeCategory.content_markdown ?? "") ||
        !!notesEditor.current.saving || !!notesEditor.current.error || !!notesEditor.current.conflict)} onSave={saveCategoryAppearance} />}
    notes={<CategoryBlockComposer key={`${activeCategory.site_id}:${activeCategory.id}:${canAddRow}`} category={activeCategory}
      editor={notesEditor} canEditNotes={canEditNotes} canInsert={canAddRow && activeCategory.site_id === currentSite?.id}
      creatingEntry={isCreatingRecord} createEntry={handleCreateRecord} refresh={refreshData} />}
    query={searchParams?.toString() ?? ""} onOpen={() => { clearRecordFilters(); setSelectedRecords(new Set()); setViewType("table") }} />
  const emptyRecords = <RecordsEmptyState category={!!activeCategory}
    filtered={!!(selectedRelation || recordSearchQuery.trim() || dateRange)} onClear={clearRecordFilters} />

  const handleOpenRecord: OpenRecordFromView = (recordId, orderedIds) => {
    if (!currentSite?.id) return
    router.push(openRecordFromView(currentSite.id, recordId, orderedIds, activeCategory?.id))
  }

  const handleEditTemplate = (category?: RecordCategory, fieldId?: string) => {
    if (isDemo) { toast.info(demoRecordsReadOnly); return }
    setEditingCategory(category || null)
    setEditingFieldId(fieldId)
    setIsEditorOpen(true)
  }

  const handleSaveCategory = async (data: Omit<Parameters<typeof createRecordCategory>[0], "site_id">) => {
    if (!currentSite?.id) return
    try {
      if (editingCategory) {
        const result = await updateRecordCategory(editingCategory.id, data, editingCategory.updated_at)
        if (result.conflict) refreshData()
        if (result.error) throw new Error(result.error)
        if (selectedCategory === editingCategory.id && selectedRelation && result.category?.template_fields?.some(
          (field: ValidatedTemplateField) => field.name === selectedRelation.fieldName && field.hidden,
        )) setSelectedRelation(null)
        toast.success(t("records.toast.templateUpdated") || "Template updated")
      } else {
        const result = await createRecordCategory({ ...data, site_id: currentSite.id })
        if (result.error) throw new Error(result.error)
        toast.success(t("records.toast.templateCreated") || "Template created")
      }
      await refreshData()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save category")
      throw error
    }
  }

  async function handleCreateRecord(specificCategoryId?: string, stillHere?: () => boolean) {
    if (isDemo) { toast.info(demoRecordsReadOnly); return }
    if (!currentSite?.id || creatingRecord.current) return
    
    let categoryId = typeof specificCategoryId === "string" ? specificCategoryId : undefined
    
    if (!categoryId) {
      if (selectedCategory !== "all") {
        categoryId = selectedCategory
      } else if (categories.length === 1) {
        categoryId = categories[0].id
      } else if (categories.length > 1) {
        setCategoryToCreateIn(categories[0].id)
        setIsCategorySelectOpen(true)
        return
      } else {
        toast.error(t("records.toast.selectCategory") || "Please select or create a category first")
        return
      }
    }

    creatingRecord.current = true
    setIsCreatingRecord(true)
    try {
      const { record, error } = await createRecord({
        site_id: currentSite.id, category_id: categoryId, title: t("records.untitled") || "Untitled Record",
      })
      if (stillHere && !stillHere()) return
      if (error) toast.error(error)
      else if (record) {
        setIsCategorySelectOpen(false)
        router.push(recordHref(record.id, activeCategory?.id))
      }
    } catch {
      toast.error("Unable to create record. Please try again.")
    } finally {
      creatingRecord.current = false
      setIsCreatingRecord(false)
    }
  }

  const createFromTopBar = useEffectEvent(() => { void handleCreateRecord() })
  useEffect(() => {
    window.addEventListener("records:create", createFromTopBar)
    return () => window.removeEventListener("records:create", createFromTopBar)
  }, [])

  const sidebarProps: RecordsSidebarProps = {
    categories, records, selectedCategory, selectedRelation, isCollapsed: isSidebarCollapsed,
    showSharedWithMe: isRealSiteId(currentSite?.id) && !isDemo,
    onReorder: canEditBoard ? reorderCategories : undefined, onReparent: canEditBoard ? reparentCategory : undefined,
    onSelectCategory(id, relation) { setSelectedCategory(id); setSelectedRelation(relation); setCurrentPage(1) },
    onEditTemplate: handleEditTemplate, onCreateCategory: () => handleEditTemplate(),
    onOpenTrash: isDemo ? undefined : action => currentSite?.id && setTrash({ siteId: currentSite.id, action }),
  }
  const previewContent = usePreviewHandoff('records', isLoading &&
    !loadError && selectedCategory === 'all' && !recordSearchQuery && !dateRange && currentPage === 1)
  if (previewContent) return previewContent

  return (
    <div className={cn("workspace-collection relative flex", viewType === "table" && recordsTableViewportClassName)}>
      <TopBarListState empty={!currentSite?.id || isLoading || loadError ? undefined : records.length === 0} />
      {/* Sidebar */}
      <div 
        className={cn(
          "hidden md:block fixed top-[var(--topbar-height,64px)] h-[calc(100dvh-var(--topbar-height,64px))] transition-[width,opacity,left] duration-300 ease-in-out z-[100]",
          isSidebarCollapsed ? "w-0 opacity-0" : "w-[319px] opacity-100"
        )}
        style={{ left: sidebarLeft }}
      >
        {!isMobile && <RecordsSidebar {...sidebarProps} />}
      </div>

      {/* Main content */}
      <RecordsCollectionPane table={viewType === "table"} sidebarOpen={!isSidebarCollapsed} artifact={searchParams?.get("artifact") === "true"}
        label={recordsTitle} scrollRef={scrollport} toolbar={
          <RecordsPageHeader
            isMobile={isMobile}
            isSidebarCollapsed={isSidebarCollapsed}
            toggleSidebar={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
          >
            {isMobile && <RecordsMobileCategories {...sidebarProps} />}
            {
              notesEditor.current ? (
                <CategoryMarkdownToolbar editor={notesEditor} />
              ) : !isDemo && selectedRecords.size > 0 ? (
                <RecordsBulkToolbar siteId={currentSite?.id} {...{ records, selectedRecords, setSelectedRecords, isBulkActionLoading,
                  categories, handleBulkStatusChange, handleBulkCategoryChange, handleBulkDelete }} />
              ) : (
                <RecordsToolbar
                  searchQuery={recordSearchQuery}
                  onSearchChange={value => { setRecordSearchQuery(value); setCurrentPage(1) }}
                  groupBy={grouping.value} suggestions={grouping.suggestions} onGroupChange={value => { grouping.onChange(value); setCurrentPage(1) }}
                  dateRange={dateRange}
                  onDateChange={range => { setDateRange(range); setCurrentPage(1) }}
                  sortBy={sortBy} onSortChange={setSortBy}
                  viewType={viewType} onViewChange={setViewType}
                />
              )
            }
          </RecordsPageHeader>
        }>
            {isLoading ? (
              <div className={cn("min-h-full min-w-0", viewType === "graph" ? "" : viewType === "kanban" ? "py-4 md:py-8 px-4" : "p-4 md:p-8")}>
                {viewType === "table" ? (
                  <RecordsTableSkeleton />
                ) : viewType === "calendar" ? (
                  <RecordsCalendarSkeleton />
                ) : viewType === "graph" ? (
                  <div className="w-full h-[calc(100vh-var(--topbar-height)-var(--workspace-header-height))] min-h-[600px] bg-muted/20 animate-pulse" />
                ) : (
                  <RecordsKanbanSkeleton />
                )}
              </div>
            ) : loadError ? (
              <div role="alert" className="p-8">
                <p>{loadError}</p>
                <Button variant="outline" onClick={() => void refreshData()}>{t("common.retry") || "Retry"}</Button>
              </div>
            ) : (
              <div className={viewType === "table" ? "contents" : cn("min-h-full min-w-0 flex flex-col",
                viewType === "graph" ? "" : viewType === "kanban" ? "py-4 md:py-8 px-4" : "p-4 md:p-8")}>
                {heading}
                {viewType === "table" ? (
                  <div className="min-w-0 shrink-0 px-4 py-4 md:px-8 md:pb-8">
                    {filteredRecords.length === 0 ? emptyRecords : <RecordsTable
                      activeCategory={activeCategory}
                      onTableFocus={notesEditor.finishEditing}
                      onSaveProperty={saveRecordProperty}
                      onAddProperty={addTableProperty}
                      onAddRow={canAddRow ? () => void handleCreateRecord() : undefined}
                      isAddingRow={isCreatingRecord}
                      onManageProperties={handleEditTemplate}
                      onViewCategory={viewTableCategory}
                      records={tableOrder.slice((visiblePage - 1) * itemsPerPage, visiblePage * itemsPerPage)}
                      currentPage={visiblePage}
                      itemsPerPage={itemsPerPage}
                      totalRecords={filteredRecords.length}
                      onPageChange={setCurrentPage}
                      onItemsPerPageChange={(val) => { setItemsPerPage(Number(val)); setCurrentPage(1); }}
                      onRecordClick={record => handleOpenRecord(record.id, getTableRecordOrder(filteredRecords, groupBy, itemsPerPage))}
                      categories={categories}
                      selectedRecords={selectedRecords}
                      onToggleRecordSelection={(id) => {
                        if (isDemo) { toast.info(demoRecordsReadOnly); return }
                        const next = new Set(selectedRecords)
                        if (next.has(id)) next.delete(id)
                        else next.add(id)
                        setSelectedRecords(next)
                      }}
                      groupBy={groupBy}
                    />}
                  </div>
                ) : filteredRecords.length === 0 ? emptyRecords : viewType === "calendar" ? (
                  <RecordsCalendar
                    records={filteredRecords}
                    onRecordClick={handleOpenRecord}
                    onSaveProperty={saveRecordProperty}
                  />
                ) : viewType === "graph" ? (
                  <RecordsGraph
                    records={filteredRecords}
                    onRecordClick={handleOpenRecord}
                    onSaveProperty={saveRecordProperty}
                    toolsOffsetLeft={
                      isMobile
                        ? 16
                        : sidebarWidth + (isLayoutCollapsed ? 28 : 12) + (!isSidebarCollapsed ? 319 : 0)
                    }
                  />
                ) : (
                  <RecordsKanban
                    records={filteredRecords}
                    onSaveProperty={boardSave}
                    sortBy={sortBy}
                    onUpdateRecordStatus={async (recordId, newStatus) => {
                      if (!canEditBoard || (groupBy !== 'status' && groupBy !== 'category')) throw new Error('Record is read-only.')
                      const result = await updateLoadedRecord(recordId, groupBy === 'status' ? { status: newStatus } : { category_id: newStatus })
                      if (result.error) throw new Error(result.error)
                      await refreshData()
                    }}
                    onRecordClick={handleOpenRecord}
                    kanbanPagination={{}}
                    onLoadMore={() => {}}
                    totalCounts={{}}
                    selectedRecords={selectedRecords}
                    onToggleRecordSelection={(id) => {
                      if (isDemo) { toast.info(demoRecordsReadOnly); return }
                      const next = new Set(selectedRecords)
                      if (next.has(id)) next.delete(id)
                      else next.add(id)
                      setSelectedRecords(next)
                    }}
                    groupBy={groupBy}
                    categories={categories}
                  />
                )}
              </div>
            )}
      </RecordsCollectionPane>

      {isEditorOpen && !isDemo && (
        <CategoryTemplateEditor
          isOpen={isEditorOpen}
          onClose={() => setIsEditorOpen(false)}
          category={editingCategory}
          initialFieldId={editingFieldId}
          categories={categories}
          onSave={handleSaveCategory}
          onDeleted={() => {
            setIsEditorOpen(false)
            setEditingCategory(null)
            setSelectedCategory("all")
            setSelectedRelation(null)
            setSelectedRecords(new Set())
            setCurrentPage(1)
            refreshData()
            toast.success("Collection moved to Trash")
          }}
        />
      )}

      {trash && trash.siteId === currentSite?.id && (
        <RecordsTrashDialog key={trash.siteId} siteId={trash.siteId} initialAction={trash.action}
          onClose={() => setTrash(null)} onRestored={refreshData} />
      )}

      {isCategorySelectOpen && (
        <Dialog open={isCategorySelectOpen} onOpenChange={setIsCategorySelectOpen}>
          <DialogContent size="sm" aria-describedby={undefined}>
            <DialogHeader>
              <DialogTitle>{t("records.selectCategoryToCreate") || "Select Category"}</DialogTitle>
            </DialogHeader>
            <div className="py-4">
              <Select value={categoryToCreateIn} onValueChange={setCategoryToCreateIn}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={t("records.toast.selectCategory") || "Select a category"} />
                </SelectTrigger>
                <SelectContent>
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setIsCategorySelectOpen(false)}>
                {t("common.cancel") || "Cancel"}
              </Button>
              <Button 
                onClick={() => handleCreateRecord(categoryToCreateIn)} 
                disabled={isCreatingRecord || !categoryToCreateIn}
              >
                {isCreatingRecord ? <Loader className="h-4 w-4 animate-spin mr-2" /> : null}
                {t("common.create") || "Create"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
