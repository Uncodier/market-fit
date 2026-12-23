"use client"

import type { OrderWithRelations } from "../types"
import { Badge } from "@/app/components/ui/badge"
import { Clock, CheckCircle2, Ban, PlayCircle } from "@/app/components/ui/icons"
import { DragDropContext, Droppable, Draggable, DropResult } from "@hello-pangea/dnd"
import { ORDER_STATUSES, STATUS_BORDER_COLORS } from "./OrdersKanbanSkeleton"
import { cn } from "@/lib/utils"
import { useLocalization } from "@/app/context/LocalizationContext"
import { EmptyCard } from "@/app/components/ui/empty-card"
import { useMemo } from "react"
import { GroupableBoard } from "@/app/components/ui/collection-grouping-board"
import type { GroupingField } from "@/lib/collections/grouping"
import { marketplaceMetadata } from "@/lib/marketplace/presentation"
import { OrderBoardCard, type OrderBoardActions, formatCurrency, orderFulfillmentLabel, orderSourceLabel } from "./OrderBoardCard"

interface OrdersKanbanProps extends OrderBoardActions {
  orders: OrderWithRelations[]
  onOrderClick: (order: OrderWithRelations, orderedOrders?: OrderWithRelations[]) => void
  onUpdateOrderStatus: (orderId: string, newStatus: string) => void
}

const STATUS_ICONS: Record<string, typeof Clock> = {
  in_progress: PlayCircle, completed: CheckCircle2, cancelled: Ban,
}

export function OrdersKanban({
  orders,
  onOrderClick,
  onUpdateOrderStatus,
  ...actions
}: OrdersKanbanProps) {
  const { t } = useLocalization()
  const { canCancel } = actions
  const fields = useMemo<GroupingField<OrderWithRelations>[]>(() => [
    { value: "fulfillment", label: t("orders.detail.fulfillment"), getValue: order => orderFulfillmentLabel(order, t) },
    { value: "source", label: t("orders.table.source"), getValue: order => orderSourceLabel(order, t) },
  ], [t])

  const onDragEnd = (result: DropResult) => {
    const { destination, source, draggableId } = result
    if (!canCancel || marketplaceMetadata(orders.find((order) => order.id === draggableId)?.metadata)) return

    if (!destination || destination.droppableId === source.droppableId) return

    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(50)
    }

    onUpdateOrderStatus(draggableId, destination.droppableId)
  }

  const openOrder = (order: OrderWithRelations) => onOrderClick(order, ORDER_STATUSES.flatMap(column => orders.filter(item => item.status === column.id)))

  const nativeBoard = (
    <DragDropContext onDragEnd={onDragEnd}>
      <div className="w-full min-w-0 overflow-x-auto pb-4">
        <div className="flex w-max min-w-full items-start gap-4 px-4 md:px-8">
          {ORDER_STATUSES.map((status) => {
            const statusOrders = orders.filter(order => order.status === status.id)
            const totalAmount = statusOrders.reduce((sum, order) => sum + (order.total || 0), 0)
            const StatusIcon = STATUS_ICONS[status.id] ?? Clock
            
            return (
              <div key={status.id} className="w-72 md:w-80 max-w-full min-w-0 flex flex-col">
                <div 
                  className={cn(
                    "bg-background/80 backdrop-blur-sm rounded-t-lg p-3.5 border-b-[3px] border-x border-t shadow-sm sticky top-0 z-10 shrink-0",
                    STATUS_BORDER_COLORS[status.id] || "border-b-primary/30"
                  )}
                >
                  <div className="flex items-center justify-between mb-0.5">
                    <h3 className="font-semibold text-xs uppercase tracking-wider text-foreground/80 flex items-center gap-2">
                      <StatusIcon size={14} className="opacity-70" />
                      {t(`orders.status.${status.id}`) || status.name}
                    </h3>
                    <Badge variant="secondary" className="text-[10px] px-1.5 py-0 h-5 font-medium bg-secondary/50">
                      {statusOrders.length}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground font-medium">
                    {/* Note: This total assumes mixed currencies are not prevalent or is just a rough estimate; could be improved if strict multi-currency is needed later */}
                    {formatCurrency(totalAmount)}
                  </p>
                </div>

                <Droppable droppableId={status.id}>
                  {(provided, snapshot) => (
                      <div
                        ref={provided.innerRef}
                        {...provided.droppableProps}
                        className={cn(
                          "bg-muted/30 rounded-b-lg p-3 border-b border-x flex flex-col transition-colors min-h-[150px]",
                          snapshot.isDraggingOver && "bg-muted/60 border-primary/20 shadow-inner"
                        )}
                      >
                      {statusOrders.length > 0 ? (
                        statusOrders.map((order, index) => (
                            <Draggable key={order.id} draggableId={order.id} index={index} isDragDisabled={Boolean(marketplaceMetadata(order.metadata)) || !canCancel}>
                              {(provided, snapshot) => (
                                <div
                                  ref={provided.innerRef}
                                  {...provided.draggableProps}
                                  {...provided.dragHandleProps}
                                >
                                  <OrderBoardCard order={order} onOpen={openOrder} isDragging={snapshot.isDragging} {...actions} />
                                </div>
                              )}
                            </Draggable>
                        ))
                      ) : (
                        <div className="flex-1 flex flex-col justify-center min-h-[160px] py-4">
                          <EmptyCard
                            icon={<Clock className="text-muted-foreground/40" size={24} />}
                            title={t('orders.kanban.empty') || "No orders"}
                            description={t('orders.kanban.emptyDescription') || "No orders in this status."}
                            variant="fancy"
                            showShadow={false}
                            className="bg-transparent border-none shadow-none"
                            contentClassName="min-h-[160px] pb-0 p-2" />
                        </div>
                      )}
                      {provided.placeholder}
                    </div>
                  )}
                </Droppable>
              </div>
            )
          })}
        </div>
      </div>
    </DragDropContext>
  )

  return (
    <GroupableBoard rows={orders} fields={fields} defaultLabel={t("common.status")} getKey={order => order.id}
      renderCard={(order, ordered) => <OrderBoardCard order={order} onOpen={row => onOrderClick(row, ordered)} {...actions} />}>
      {nativeBoard}
    </GroupableBoard>
  )
}

export { OrdersKanbanSkeleton } from "./OrdersKanbanSkeleton"
