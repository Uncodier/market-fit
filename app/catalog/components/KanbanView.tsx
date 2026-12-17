"use client"

import { useMemo, useState } from "react"
import { DragDropContext, Droppable, Draggable, type DropResult } from "@hello-pangea/dnd"
import { Badge } from "@/app/components/ui/badge"
import { cn } from "@/lib/utils"
import type { CatalogItem, CatalogCategory } from "@/app/types"
import { GroupableBoard } from "@/app/components/ui/collection-grouping-board"
import type { GroupingField } from "@/lib/collections/grouping"
import { CatalogBoardCard, availabilityLabel } from "./CatalogBoardCard"
import { useLocalization } from "@/app/context/LocalizationContext"
import { GripHorizontal } from "@/app/components/ui/icons"

import { Button } from "@/app/components/ui/button"
import type { CatalogResultKind } from "@/lib/catalog-search/types"

interface KanbanViewProps {
  onMoveAvailability?: (row: CatalogItem, mode: CatalogItem['availability_mode']) => Promise<void>
  siteId?: string
  items: CatalogItem[]
  categories: CatalogCategory[]
  onDragEnd?: (result: DropResult) => void
  isDragEnabled?: boolean
  searchQuery?: string
  resultKind?: CatalogResultKind
}

export function KanbanView({
  siteId,
  onMoveAvailability,
  items, 
  categories,
  onDragEnd,
  isDragEnabled = false,
  searchQuery,
  resultKind = "matched",
}: KanbanViewProps) {
  const { t } = useLocalization()
  const [visibleCounts, setVisibleCounts] = useState<Record<string, number>>({})

  const getVisibleCount = (id: string) => visibleCounts[id] || 10
  
  const loadMore = (columnId: string, totalItems: number) => {
    setVisibleCounts(prev => {
      const current = prev[columnId] || 10
      if (current >= totalItems) return prev
      return { ...prev, [columnId]: current + 10 }
    })
  }

  // Group items by category_id
  const itemsByCategoryId = useMemo(() => {
    const grouped: Record<string, CatalogItem[]> = {}
    items.forEach(item => {
      let catId = item.category_id || "uncategorized"
      if (item.parent_id) {
        catId = "variants"
      }
      if (!grouped[catId]) grouped[catId] = []
      grouped[catId].push(item)
    })
    return grouped
  }, [items])

  const orderedColumns = useMemo(() => {
    if (searchQuery?.trim()) return [{ id: "search-results", items,
      name: resultKind === "related" && items.length > 0 ? t("catalog.search.relatedResults") : "Search results · relevance" }]
    const cols = categories.map(cat => ({
      id: cat.id,
      name: cat.name,
      items: itemsByCategoryId[cat.id] || []
    }))
    
    // Always append Uncategorized if it has items or if there's no search query
    const uncategorizedItems = itemsByCategoryId["uncategorized"] || []
    if (uncategorizedItems.length > 0 || cols.length === 0) {
      cols.push({
        id: "uncategorized",
        name: t('catalog.uncategorized') || "Uncategorized",
        items: uncategorizedItems
      })
    }
    
    const variantItems = itemsByCategoryId["variants"] || []
    if (variantItems.length > 0) {
      cols.push({
        id: "variants",
        name: t('catalog.kind.variant') || "Variants",
        items: variantItems
      })
    }
    
    return cols
  }, [categories, itemsByCategoryId, t, searchQuery, items, resultKind])

  const fields = useMemo<GroupingField<CatalogItem>[]>(() => [
    { value: "kind", label: t("catalog.kind.label"), getValue: item => item.parent_id
      ? t("catalog.kind.variant") : t(`catalog.kind.${item.kind === "digital_asset" ? "digitalAsset" : item.kind}`) },
    { value: "availability", label: t("catalog.form.availabilityMode"), getValue: item => availabilityLabel(item, t),
      move: onMoveAvailability && { canMove: row => row.site_id === siteId && row.status === 'active',
        getTarget: row => row.availability_mode,
        save: async (row, target) => {
          if (target !== 'always' && target !== 'manual' && target !== 'inventory') throw new Error('Invalid availability mode')
          await onMoveAvailability(row, target)
        } } },
  ], [t, siteId, onMoveAvailability])
  const nativePaths = () => orderedColumns.flatMap(col => col.items.slice(0, getVisibleCount(col.id)).map(row => `/catalog/${row.id}`))

  const nativeBoard = (
    <div className="w-full min-w-0 overflow-x-auto">
      <div className="pb-8">
        <DragDropContext onDragEnd={result => onDragEnd?.(result)}>
          <Droppable droppableId="categories-board" type="category" direction="horizontal" isDropDisabled={!isDragEnabled}>
            {(providedBoard) => (
              <div 
                ref={providedBoard.innerRef} 
                {...providedBoard.droppableProps}
                className="flex w-max min-w-full items-start gap-4 px-4 md:px-6 pb-4"
              >
                {orderedColumns.map((column, colIndex) => {
                  const isUncategorized = column.id === "uncategorized"
                  const isVariants = column.id === "variants"
                  const canDragColumn = isDragEnabled && !isUncategorized && !isVariants
                  const canDropItems = isDragEnabled && !isVariants
                  const visibleItems = column.items.slice(0, getVisibleCount(column.id))
                  return (
                    <Draggable 
                      key={column.id} 
                      draggableId={column.id} 
                      index={colIndex}
                      isDragDisabled={!canDragColumn}
                    >
                      {(providedCol, snapshotCol) => (
                        <div 
                          ref={providedCol.innerRef}
                          {...providedCol.draggableProps}
                          className={cn(
                            "flex flex-col w-[280px] max-w-full min-w-0",
                            snapshotCol.isDragging && "opacity-80"
                          )}
                          style={providedCol.draggableProps.style}
                        >
                          <div className="mb-2 flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              {canDragColumn && (
                                <div
                                  {...providedCol.dragHandleProps}
                                  className="cursor-grab active:cursor-grabbing text-muted-foreground/50 hover:text-foreground"
                                >
                                  <GripHorizontal className="h-4 w-4" />
                                </div>
                              )}
                              <h3 className="font-medium text-sm">
                                {column.name}
                              </h3>
                            </div>
                            <Badge variant="outline">{column.items.length}</Badge>
                          </div>
                          
                          <div 
                            className="w-full rounded-md p-2 bg-muted/30/80 dark:bg-[rgb(2,8,23)]/5 flex-1 flex flex-col"
                          >
                            <Droppable droppableId={column.id} type="item" isDropDisabled={!canDropItems}>
                              {(provided, snapshot) => (
                                  <div
                                    ref={provided.innerRef}
                                    {...provided.droppableProps}
                                    className={cn(
                                      "min-h-[150px]",
                                      snapshot.isDraggingOver && 'bg-muted/80 dark:bg-primary/10 rounded-md'
                                    )}
                                  >
                                  {visibleItems.map((item, index) => (
                                    <Draggable 
                                      key={item.id} 
                                      draggableId={item.id} 
                                      index={index}
                                      isDragDisabled={!isDragEnabled || isVariants}
                                    >
                                      {(providedRow, snapshotRow) => (
                                        <CatalogBoardCard item={item} siteId={siteId}
                                          paths={nativePaths} drag={providedRow} isDragging={snapshotRow.isDragging} />
                                      )}
                                    </Draggable>
                                  ))}
                                  {column.items.length > visibleItems.length && (
                                    <div className="pt-2 pb-4 flex justify-center">
                                      <Button variant="ghost" size="sm" onClick={() => loadMore(column.id, column.items.length)}>
                                        {t('common.loadMore') || 'Load 10 more'}
                                      </Button>
                                    </div>
                                  )}
                                  {provided.placeholder}
                                </div>
                              )}
                            </Droppable>
                          </div>
                        </div>
                      )}
                    </Draggable>
                  )
                })}
                {providedBoard.placeholder}
              </div>
            )}
          </Droppable>
        </DragDropContext>
      </div>
    </div>
  )

  return (
    <GroupableBoard rows={items} fields={fields} defaultLabel={searchQuery?.trim() ? orderedColumns[0].name : t("common.category")}
      getKey={item => item.id} renderCard={(item, ordered) => <CatalogBoardCard item={item} siteId={siteId}
        paths={() => ordered.map(row => `/catalog/${row.id}`)} />}>
      {nativeBoard}
    </GroupableBoard>
  )
}
