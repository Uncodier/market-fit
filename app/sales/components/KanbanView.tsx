"use client"

import React from "react"
import { DragDropContext, Droppable, Draggable, type DropResult } from "@hello-pangea/dnd"
import { Badge } from "@/app/components/ui/badge"
import { cn } from "@/lib/utils"
import type { Sale } from "@/app/types"
import type { SalesListRow } from "../sales-list-row"
import { useLocalization } from "@/app/context/LocalizationContext"
import { GroupableBoard } from "@/app/components/ui/collection-grouping-board"
import type { GroupingField } from "@/lib/collections/grouping"
import { SaleBoardCard } from "./SaleBoardCard"

// Sale statuses
const SALE_STATUSES = [
  { id: 'draft', name: 'Draft' },
  { id: 'pending', name: 'Pending' },
  { id: 'completed', name: 'Completed' },
  { id: 'cancelled', name: 'Cancelled' },
  { id: 'refunded', name: 'Refunded' }
]

interface KanbanViewProps {
  siteId?: string
  onGroupMove?: (sale: SalesListRow, field: 'source' | 'segment', target: string | null) => Promise<void>
  sales: SalesListRow[]
  onUpdateSaleStatus: (saleId: string, newStatus: string) => Promise<void>
  onSaleClick: (sale: Sale, orderedSales?: Sale[]) => void
  onPrintSale: (sale: Sale) => void
  onRegisterPayment: (sale: Sale) => void
}

export function KanbanView({ 
  siteId, onGroupMove,
  sales, 
  onUpdateSaleStatus, 
  onSaleClick,
  onPrintSale,
  onRegisterPayment
}: KanbanViewProps) {
  const { t } = useLocalization()
  const fields = React.useMemo<GroupingField<SalesListRow>[]>(() => {
    const canMove = (sale: Sale) => sale.siteId === siteId && (sale.source === 'online' || sale.source === 'retail')
    return [
      { value: 'source', label: t('sales.table.source'), getValue: sale => sale.source, move: onGroupMove && { canMove,
        getTarget: row => row.source === 'online' || row.source === 'retail' ? row.source : undefined,
        save: (row, target) => onGroupMove(row, 'source', target) } },
      { value: 'segment', label: t('sales.table.segment'), getValue: sale => sale.segmentId ? sale.segmentName : null,
        move: onGroupMove && { canMove, allowClear: true, getTarget: row => row.segmentId ?? null,
          save: (row, target) => onGroupMove(row, 'segment', target) } },
    ]
  }, [t, siteId, onGroupMove])
  // Group sales by status
  const salesByStatus = React.useMemo(() => {
    const grouped: Record<string, SalesListRow[]> = {}
    SALE_STATUSES.forEach(status => {
      grouped[status.id] = sales.filter(sale => sale.status === status.id)
    })
    return grouped
  }, [sales])

  // Handle drag end
  const handleDragEnd = async (result: DropResult) => {
    const { destination, source, draggableId } = result

    // If there's no destination or the item was dropped in its original position
    if (!destination || (destination.droppableId === source.droppableId && destination.index === source.index)) {
      return
    }

    // Update the sale status
    await onUpdateSaleStatus(draggableId, destination.droppableId)
  }

  const openSale = (sale: Sale) => onSaleClick(sale, SALE_STATUSES.flatMap(column => salesByStatus[column.id]))
  const actions = { onPrintSale, onRegisterPayment }

  const nativeBoard = (
    <div className="w-full min-w-0 overflow-x-auto">
      <div className="pb-8">
        <DragDropContext onDragEnd={handleDragEnd}>
          <div className="flex w-max min-w-full items-start gap-4 px-4 md:px-8 pb-4">
            {SALE_STATUSES.map(status => (
              <div key={status.id} className="flex flex-col w-[280px] max-w-full min-w-0">
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="font-medium text-sm">{status.name}</h3>
                  <Badge variant="outline">{salesByStatus[status.id].length}</Badge>
                </div>
                
                <Droppable droppableId={status.id}>
                  {(provided, snapshot) => (
                    <div
                      ref={provided.innerRef}
                      {...provided.droppableProps}
                      className={cn(
                        "flex-1 min-h-[150px] flex flex-col",
                        snapshot.isDraggingOver 
                          ? 'bg-gray-100/80 dark:bg-primary/10 rounded-md' 
                          : ''
                      )}
                    >
                      <div 
                        className="w-full rounded-md p-2 bg-gray-50/80 dark:bg-[rgb(2,8,23)]/5 flex flex-col"
                      >
                        {salesByStatus[status.id].map((sale, index) => (
                          <Draggable key={sale.id} draggableId={sale.id} index={index}>
                            {(provided, snapshot) => (
                              <SaleBoardCard sale={sale} onOpen={openSale} drag={provided} isDragging={snapshot.isDragging} {...actions} />
                            )}
                          </Draggable>
                        ))}
                        {provided.placeholder}
                      </div>
                    </div>
                  )}
                </Droppable>
              </div>
            ))}
          </div>
        </DragDropContext>
      </div>
    </div>
  )

  return (
    <GroupableBoard rows={sales} fields={fields} defaultLabel={t("common.status")} getKey={sale => sale.id}
      renderCard={(sale, ordered) => <SaleBoardCard sale={sale} onOpen={row => onSaleClick(row, ordered)} {...actions} />}>
      {nativeBoard}
    </GroupableBoard>
  )
}
