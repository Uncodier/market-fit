import { relationValueIds } from "../lib/relation-values"
import { buildPreviewRequests, fieldPreviewKey, fetchPreviewBatches } from "../lib/entity-preview-request"
import { recordFieldLabel } from "../lib/field-values"
import { createElement, useState, useEffect, useMemo } from "react"
import Link from "next/link"
import { RecordCategory, RecordItem, resolveRelationsForSidebar } from "../actions"
import { Button } from "@/app/components/ui/button"
import { Folder, Settings, Plus, ChevronRight, ChevronDown, FileText, Users, Building, Briefcase, Megaphone, CheckSquare, Banknote, ShoppingCart, Quotes } from "@/app/components/ui/icons"
import { ScrollArea } from "@/app/components/ui/scroll-area"
import { Skeleton } from "@/app/components/ui/skeleton"
import { SidebarFilterRow, sidebarFilterRowStyle as rowStyle } from "@/app/components/ui/sidebar-filter-row"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/app/components/ui/dropdown-menu"
import { useLocalization } from "@/app/context/LocalizationContext"
import { getCategoryIconComponent, isEmojiIcon } from "./category-icon"
import { RecordMemberFilter } from "./RecordMemberFilter"
import { useUserData } from "@/app/hooks/use-user-data"
import { recordsSidebarSurfaceClassName } from "./records-table-layout"
import { SortableRecordCategories, type SidebarCategoryBranch } from "./SortableRecordCategories"
import type { DraggableProvidedDragHandleProps } from "@hello-pangea/dnd"
import type { SaveSidebarOrder, SaveSidebarParent } from "../lib/sidebar-category-order"

export type TrashQuickAction = "restore" | "empty"

export interface RecordsSidebarProps {
  categories: RecordCategory[]
  records: RecordItem[]
  selectedCategory: string
  selectedRelation: { fieldName: string, targetId: string } | null
  onSelectCategory: (id: string, relation: { fieldName: string, targetId: string } | null) => void
  isCollapsed: boolean
  showSharedWithMe?: boolean
  onEditTemplate?: (category: RecordCategory) => void
  onCreateCategory?: () => void
  onOpenTrash?: (action?: TrashQuickAction) => void
  onReorder?: SaveSidebarOrder
  onReparent?: SaveSidebarParent
}

const getIcon = (target: string) => {
  switch (target) {
    case 'lead': return <Users className="h-3.5 w-3.5" />
    case 'company': return <Building className="h-3.5 w-3.5" />
    case 'deal': return <Briefcase className="h-3.5 w-3.5" />
    case 'team_member': return <Users className="h-3.5 w-3.5" />
    case 'campaign': return <Megaphone className="h-3.5 w-3.5" />
    case 'content': return <FileText className="h-3.5 w-3.5" />
    case 'task': return <CheckSquare className="h-3.5 w-3.5" />
    case 'sale': return <Banknote className="h-3.5 w-3.5" />
    case 'purchase': return <ShoppingCart className="h-3.5 w-3.5" />
    case 'quotation': return <Quotes className="h-3.5 w-3.5" />
    case 'record': return <FileText className="h-3.5 w-3.5" />
    default: return <FileText className="h-3.5 w-3.5" />
  }
}

function getSidebarCategoryIcon(icon: RecordCategory['icon']) {
  const Icon = getCategoryIconComponent(icon)
  if (Icon) return createElement(Icon, { className: "size-3.5" })
  if (isEmojiIcon(icon)) return <span className="text-sm leading-none">{icon}</span>
  return <Folder className="size-3.5" />
}

function CategoryItem({
  category,
  records,
  selectedCategory,
  selectedRelation,
  onSelectCategory,
  onEditTemplate, dragProps, branch
}: {
  category: RecordCategory
  records: RecordItem[]
  selectedCategory: string
  selectedRelation: { fieldName: string, targetId: string } | null
  onSelectCategory: (id: string, relation: { fieldName: string, targetId: string } | null) => void
  onEditTemplate?: (category: RecordCategory) => void
  dragProps?: DraggableProvidedDragHandleProps | null
  branch: SidebarCategoryBranch
}) {
  const { t } = useLocalization()
  const [isExpanded, setIsExpanded] = useState(selectedCategory === category.id)
  const [expandedRelations, setExpandedRelations] = useState<Record<string, boolean>>(() => {
    // Reveal the current filter when opening the category browser.
    if (selectedCategory === category.id && selectedRelation) {
      return { [selectedRelation.fieldName]: true }
    }
    return {}
  })
  // Find relation fields in this category
  const relationFields = useMemo(() => (category.template_fields || []).filter(field => field.type === 'relation' && !field.hidden), [category.template_fields])

  // Find unique target IDs used in records for this category
  const categoryRecords = useMemo(() => records.filter(r => r.site_id === category.site_id && r.category_id === category.id), [records, category.site_id, category.id])
  const previewRequests = useMemo(() => isExpanded ? categoryRecords.flatMap(record =>
    buildPreviewRequests(relationFields, record.relations)) : [], [isExpanded, categoryRecords, relationFields])
  const [preview, setPreview] = useState<{ requests: typeof previewRequests; names: Record<string, string> }>()
  const resolvedNames = preview?.requests === previewRequests ? preview.names : {}
  const isLoading = !!category.site_id && previewRequests.length > 0 && preview?.requests !== previewRequests
  const { userData } = useUserData(Object.keys(resolvedNames).filter(key => key.startsWith("team_member:"))
    .map(key => key.slice("team_member:".length)), category.site_id)
  
  const relationsTree: Record<string, { fieldName: string, label: string, target: string, counts: Map<string, number> }> = {}
  
  relationFields.forEach(field => {
    const counts = new Map<string, number>()
    categoryRecords.forEach(r => {
      for (const id of relationValueIds(field, r.relations?.[field.name])) counts.set(id, (counts.get(id) ?? 0) + 1)
    })
    
    if (counts.size > 0) {
      relationsTree[field.id] = {
        fieldName: field.name,
        label: recordFieldLabel(field),
        target: field.relationTarget || 'lead',
        counts
      }
    }
  })

  useEffect(() => {
    if (!previewRequests.length || !category.site_id) return
    let active = true
    const publish = (names: Record<string, string>) => {
      if (active) setPreview({ requests: previewRequests, names })
    }
    void fetchPreviewBatches(previewRequests, category.site_id, resolveRelationsForSidebar).then(publish, () => publish({}))
    return () => { active = false }
  }, [previewRequests, category.site_id])

  const hasSubfolders = Object.keys(relationsTree).length > 0
  const canExpand = hasSubfolders || branch.hasChildren
  const showExpanded = branch.hasChildren ? branch.expanded : isExpanded
  function expandRow(open: boolean) {
    if (branch.hasChildren) branch.setExpanded(open)
    setIsExpanded(open)
  }
  const isSelected = selectedCategory === category.id && !selectedRelation

  return (
    <div>
      <div data-category-row={category.id} className="group/category-row relative flex items-center mb-[2px]">
        <SidebarFilterRow
          {...dragProps}
          selected={isSelected}
          className={`peer relative ${canExpand ? "pr-[60px]" : "pr-10"} ${dragProps ? "cursor-grab active:cursor-grabbing" : ""}`}
          label={category.name}
          icon={getSidebarCategoryIcon(category.icon)}
          onClick={() => {
            expandRow(true)
            onSelectCategory(category.id, null)
          }}
        />
        {canExpand && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="absolute right-8 h-5 w-5 rounded-md text-muted-foreground [@media(hover:hover)]:opacity-0 group-hover/category-row:opacity-100 peer-focus-visible:opacity-100 focus-visible:opacity-100"
            aria-label={branch.hasChildren ? `Toggle subcategories for ${category.name}` : `Toggle relations for ${category.name}`}
            aria-expanded={showExpanded}
            onClick={() => expandRow(!showExpanded)}
          >
            {showExpanded ? <ChevronDown aria-hidden className="h-3 w-3" /> : <ChevronRight aria-hidden className="h-3 w-3" />}
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon"
          className="absolute right-1 opacity-0 group-hover/category-row:opacity-100 focus-visible:opacity-100 h-6 w-6 z-10"
          aria-label={`Edit template: ${category.name}`}
          onClick={(e) => {
            e.stopPropagation()
            onEditTemplate?.(category)
          }}
        >
          <Settings className="h-3.5 w-3.5 text-muted-foreground" />
        </Button>
      </div>
      <div data-category-drop-outlet={category.id} />
      {isExpanded && hasSubfolders && (
        <div className="pl-4 border-l ml-[14px] pr-2 mt-1 border-border/50">
          {isLoading ? (
            <div className="pl-4 py-2 space-y-2">
              <Skeleton className="h-4 w-3/4 rounded-sm" />
              <Skeleton className="h-4 w-2/3 rounded-sm" />
              <Skeleton className="h-4 w-1/2 rounded-sm" />
            </div>
          ) : (
            Object.values(relationsTree).map(tree => {
              const isRelExpanded = expandedRelations[tree.fieldName] ?? (tree.target === "team_member" && selectedCategory === category.id)

              return (
                <div key={tree.fieldName}>
                  <div className="flex items-center mb-[2px]">
                    <Button
                      variant="ghost"
                      className="group w-full min-w-0 max-w-full justify-start pl-2 pr-2 relative"
                      title={tree.label}
                      aria-expanded={isRelExpanded}
                      style={rowStyle}
                      onClick={() => setExpandedRelations(prev => ({ ...prev, [tree.fieldName]: !isRelExpanded }))}
                    >
                      <span aria-hidden className="mr-[6.5px] text-muted-foreground shrink-0">
                        {tree.target === "team_member" ? getIcon(tree.target) : <Folder className="size-3.5" />}
                      </span>
                      <span className="min-w-0 truncate flex-1 text-left">{tree.label}</span>
                      <span className="ml-1 flex h-5 w-5 shrink-0 items-center justify-center text-muted-foreground [@media(hover:hover)]:opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden="true">
                        {isRelExpanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                      </span>
                    </Button>
                  </div>

                  {isRelExpanded && (tree.target === "team_member" ? (
                    <RecordMemberFilter fieldLabel={tree.label} options={[...tree.counts].map(([id, count]) => {
                      const name = resolvedNames[`team_member:${id}`]
                      return { id, count, name, avatar: name ? userData[id]?.avatar_url : undefined }
                    })} selectedId={selectedCategory === category.id && selectedRelation?.fieldName === tree.fieldName ? selectedRelation.targetId : undefined}
                    onSelect={id => onSelectCategory(category.id, id ? { fieldName: tree.fieldName, targetId: id } : null)} />
                  ) : (
                    <div className="pl-4">
                      {Array.from(tree.counts.keys()).map(entityId => {
                        const isEntitySelected = selectedCategory === category.id && 
                                                 selectedRelation?.fieldName === tree.fieldName && 
                                                 selectedRelation?.targetId === entityId
                        const entityName = resolvedNames[fieldPreviewKey(relationFields.find(field => field.name === tree.fieldName)!, entityId)] || (t("records.sidebar.unnamed") || 'Unnamed')
                        
                        return (
                          <div key={entityId} className="flex items-center mb-[2px]">
                            <Button
                              variant={isEntitySelected ? "secondary" : "ghost"}
                              className="w-full min-w-0 max-w-full justify-start pl-2"
                              title={entityName}
                              style={rowStyle}
                              onClick={() => onSelectCategory(category.id, { fieldName: tree.fieldName, targetId: entityId })}
                            >
                              <span className="mr-[6.5px] text-muted-foreground shrink-0 flex items-center justify-center">
                                {getIcon(tree.target)}
                              </span>
                              <span className="min-w-0 truncate flex-1 text-left">{entityName}</span>
                            </Button>
                          </div>
                        )
                      })}
                    </div>
                  ))}
                </div>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}

export function RecordsSidebar({
  categories,
  records,
  selectedCategory,
  selectedRelation,
  onSelectCategory,
  isCollapsed,
  showSharedWithMe,
  onEditTemplate,
  onCreateCategory,
  onOpenTrash, onReorder, onReparent
}: RecordsSidebarProps) {
  const { t } = useLocalization()

  if (isCollapsed) return null

  return (
    <div className={`h-full min-h-0 w-full min-w-0 flex flex-col border-r border-border ${recordsSidebarSurfaceClassName}`}>
      <div className="flex shrink-0 items-center gap-2 px-4 pb-2 pt-4">
        <h2 className="min-w-0 flex-1 truncate text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          {t("applications.collections") || "Collections"}
        </h2>
        <Button 
          variant="ghost"
          size="icon" 
          className="ml-auto h-8 w-8 shrink-0 rounded-full text-muted-foreground hover:text-foreground"
          onClick={onCreateCategory}
          title={t("records.sidebar.newCategory") || "New Category"}
          aria-label={t("records.sidebar.newCategory") || "New Category"}
        >
          <Plus className="h-4 w-4" />
        </Button>
      </div>

      <ScrollArea className="flex-1 min-h-0 min-w-0 px-4 pb-4 [&_[data-radix-scroll-area-viewport]>div]:!block">
        <div>
          <SidebarFilterRow
            selected={selectedCategory === "all"}
            className={showSharedWithMe ? "mb-[2px]" : "mb-[6.5px]"}
            label={t("records.sidebar.allRecords") || "All Records"}
            icon={<Folder className="size-3.5" />}
            onClick={() => onSelectCategory("all", null)}
          />
          {showSharedWithMe && <Button asChild variant="ghost" style={rowStyle} className="mb-[6.5px] w-full min-w-0 max-w-full justify-start pl-2">
            <Link href="/records/shared" prefetch={false}>
              <Users aria-hidden className="mr-[6.5px] size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate text-left">{t("records.access.sharedWithMe") || "Shared with me"}</span>
            </Link>
          </Button>}

          <div className="space-y-0">
            <SortableRecordCategories key={categories[0]?.site_id} categories={categories} onReorder={onReorder} onReparent={onReparent}>
              {(category, dragProps, branch) => <CategoryItem {...{ category, records, selectedCategory, selectedRelation, onSelectCategory, onEditTemplate, dragProps, branch }} />}
            </SortableRecordCategories>
          </div>
        </div>
      </ScrollArea>
      {onOpenTrash && <div className="shrink-0 p-4">
        <div className="group relative flex items-center">
          <Button variant="ghost" className="w-full min-w-0 justify-start py-0 pl-2 pr-10"
            style={rowStyle} onClick={() => onOpenTrash()}>
            <span aria-hidden="true" className="mr-[6.5px] flex h-3.5 w-3.5 shrink-0 items-center justify-center text-sm leading-none">🗑️</span>
            <span className="min-w-0 flex-1 truncate text-left">Trash</span>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="ghost" size="icon" aria-label="Trash settings"
                className="absolute right-1 h-6 w-6 text-muted-foreground [@media(hover:hover)]:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100">
                <Settings aria-hidden className="h-3.5 w-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => onOpenTrash("restore")}>Restore all</DropdownMenuItem>
              <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => onOpenTrash("empty")}>Empty Trash…</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>}
    </div>
  )
}