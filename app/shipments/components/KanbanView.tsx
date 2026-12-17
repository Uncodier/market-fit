"use client"

import React from "react"
import { DragDropContext, Droppable, Draggable, type DropResult } from "@hello-pangea/dnd"
import { Badge } from "@/app/components/ui/badge"
import { cn } from "@/lib/utils"
import type { ShipmentWithRelations } from "../types"
import { useOptionalPermissions } from "@/app/context/PermissionContext"
import { useLocalization } from "@/app/context/LocalizationContext"
import { marketplaceMetadata } from "@/lib/marketplace/presentation"
import { GroupableBoard } from "@/app/components/ui/collection-grouping-board"
import type { GroupingField } from "@/lib/collections/grouping"
import { ShipmentBoardCard } from "./ShipmentBoardCard"

const SHIPMENT_STATUSES = [
  { id: 'pending', name: 'Pending' },
  { id: 'preparing', name: 'Preparing' },
  { id: 'shipped', name: 'Shipped' },
  { id: 'in_transit', name: 'In Transit' },
  { id: 'delivered', name: 'Delivered' },
  { id: 'cancelled', name: 'Cancelled' },
  { id: 'failed', name: 'Failed' }
]

interface KanbanViewProps {
  onGroupMove?: (row: ShipmentWithRelations, field: 'carrier' | 'assignee', target: string | null) => Promise<void>
  siteId?: string
  shipments: ShipmentWithRelations[]
  onUpdateShipmentStatus: (shipmentId: string, newStatus: string) => Promise<void>
}

export function KanbanView({
  siteId,
  onGroupMove,
  shipments, 
  onUpdateShipmentStatus
}: KanbanViewProps) {
  const { t } = useLocalization()
  const fields = React.useMemo<GroupingField<ShipmentWithRelations>[]>(() => {
    const canMove = (row: ShipmentWithRelations) => row.site_id === siteId && !row.metadata?.marketplace
    return [
    { value: "carrier", label: t("shipments.carrier"), getValue: shipment => shipment.carrier,
      move: onGroupMove && { allowClear: true, canMove, getTarget: row => row.carrier || null, save: (row, target) => onGroupMove(row, 'carrier', target) } },
    { value: "location", label: t("common.location"), getValue: shipment => shipment.locations?.name },
    { value: "assignee", label: t("assignee"), getValue: shipment => shipment.assignee_profile?.name,
      move: onGroupMove && { allowClear: true, canMove, getTarget: row => row.assigned_to ?? null, save: (row, target) => onGroupMove(row, 'assignee', target) } },
    ]
  }, [t, onGroupMove, siteId])
  const permissions = useOptionalPermissions()
  const canEdit = Boolean(permissions?.capabilities && permissions.can("update"))
  
  // Group shipments by status
  const shipmentsByStatus = React.useMemo(() => {
    const grouped: Record<string, ShipmentWithRelations[]> = {}
    SHIPMENT_STATUSES.forEach(status => {
      grouped[status.id] = shipments.filter(shipment => shipment.status === status.id)
    })
    return grouped
  }, [shipments])

  // Handle drag end
  const handleDragEnd = async (result: DropResult) => {
    const { destination, source, draggableId } = result

    if (!destination || (destination.droppableId === source.droppableId && destination.index === source.index)) {
      return
    }
    if (!canEdit || marketplaceMetadata(shipments.find((shipment) => shipment.id === draggableId)?.metadata)) return

    await onUpdateShipmentStatus(draggableId, destination.droppableId)
  }

  const nativePaths = () => SHIPMENT_STATUSES.flatMap(column => shipmentsByStatus[column.id].map(item => `/shipments/${item.id}`))
  const nativeBoard = (
    <div className="w-full min-w-0 overflow-x-auto pb-4">
      <DragDropContext onDragEnd={handleDragEnd}>
        <div className="flex w-max min-w-full items-start gap-4 px-4 md:px-6 pb-4">
            {SHIPMENT_STATUSES.map(status => (
              <div key={status.id} className="flex flex-col w-[280px] max-w-full min-w-0">
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="font-medium text-sm">{status.name}</h3>
                  <Badge variant="outline">{shipmentsByStatus[status.id].length}</Badge>
                </div>
                
                <Droppable droppableId={status.id}>
                  {(provided, snapshot) => (
                    <div
                      ref={provided.innerRef}
                      {...provided.droppableProps}
                      className={cn(
                        "rounded-md p-2 min-h-[150px]",
                        snapshot.isDraggingOver 
                          ? 'bg-muted/80 dark:bg-primary/10' 
                          : 'bg-muted/30/80 dark:bg-[rgb(2,8,23)]/5'
                      )}
                    >
                      <div className="w-full">
                        {shipmentsByStatus[status.id].map((shipment, index) => (
                          <Draggable key={shipment.id} draggableId={shipment.id} index={index} isDragDisabled={!canEdit || Boolean(marketplaceMetadata(shipment.metadata))}>
                            {(provided, snapshot) => (
                              <ShipmentBoardCard shipment={shipment} siteId={siteId} paths={nativePaths}
                                drag={provided} isDragging={snapshot.isDragging} />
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
  )

  return (
    <GroupableBoard rows={shipments} fields={fields} defaultLabel={t("common.status")} getKey={shipment => shipment.id}
      renderCard={(shipment, ordered) => <ShipmentBoardCard shipment={shipment} siteId={siteId}
        paths={() => ordered.map(row => `/shipments/${row.id}`)} />}>
      {nativeBoard}
    </GroupableBoard>
  )
}
