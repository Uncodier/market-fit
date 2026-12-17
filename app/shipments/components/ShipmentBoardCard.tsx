import { DetailViewLink } from "@/app/components/navigation/DetailViewLink"
import type { DraggableProvided } from "@hello-pangea/dnd"
import { Card } from "@/app/components/ui/card"
import { Badge } from "@/app/components/ui/badge"
import { cn } from "@/lib/utils"
import { format, formatDistanceToNow } from "date-fns"
import { Send, ExternalLink } from "@/app/components/ui/icons"
import { navigateToOrder } from "@/lib/navigation/navigation-helpers"
import { useRouter } from "next/navigation"
import type { ShipmentWithRelations } from "../types"
import { MarketplaceBadges } from "@/app/orders/components/MarketplaceBadges"
import { asRecord, marketplaceMetadata, metadataText } from "@/lib/marketplace/presentation"

const STATUS_STYLES: Record<string, string> = {
  pending: "bg-muted text-foreground hover:bg-muted/50 border-none",
  preparing: "bg-yellow-50 text-yellow-700 dark:bg-yellow-900/50 dark:text-yellow-300 border-yellow-200 dark:border-yellow-900/50",
  shipped: "bg-blue-50 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300 border-blue-200 dark:border-blue-900/50",
  in_transit: "bg-indigo-50 text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-300 border-indigo-200 dark:border-indigo-900/50",
  delivered: "bg-green-50 text-green-700 dark:bg-green-900/50 dark:text-green-300 border-green-200 dark:border-green-900/50",
  cancelled: "bg-red-50 text-red-700 dark:bg-red-900/50 dark:text-red-300 border-red-200 dark:border-red-900/50",
  failed: "bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300 border-red-300 dark:border-red-900/50",
}

export function ShipmentBoardCard({ shipment, siteId, paths, drag, isDragging }: {
  shipment: ShipmentWithRelations
  siteId?: string
  paths: () => string[]
  drag?: DraggableProvided
  isDragging?: boolean
}) {
  const router = useRouter()
  return (
    <Card
      ref={drag?.innerRef}
      {...drag?.draggableProps}
      {...drag?.dragHandleProps}
      className={cn(
        "mb-3 transition-shadow duration-200 hover:shadow-md overflow-hidden bg-card",
        isDragging
          ? 'shadow-lg border-primary/20'
          : ''
      )}
    >
      <div className="p-3 pb-2">
        <div className="flex justify-between items-start mb-2">
          <div className="text-sm font-medium line-clamp-1">
            {shipment.sale_order_id ? (
              <button
                onClick={e => {
                  e.stopPropagation()
                  navigateToOrder({ orderId: shipment.sale_order_id!, orderNumber: shipment.sale_orders?.order_number, router })
                }}
                className="hover:underline text-blue-600 text-left"
              >
                {shipment.sale_orders?.order_number || 'Unknown Order'}
              </button>
            ) : (
              shipment.sale_orders?.order_number || 'Unknown Order'
            )}
          </div>
          <DetailViewLink
            href={`/shipments/${shipment.id}`} siteId={siteId}
            paths={paths}
            className="text-muted-foreground hover:text-muted-foreground"
            onClick={e => e.stopPropagation()}
          >
            <ExternalLink className="h-3 w-3" />
          </DetailViewLink>
        </div>
        <div className="flex items-center gap-2 mb-2">
          <MarketplaceBadges metadata={shipment.metadata} />
          <Badge className={cn(STATUS_STYLES[shipment.status], "text-[10px]")}>
            {shipment.status.replace('_', ' ').toUpperCase()}
          </Badge>
        </div>
      </div>

      <div className="px-3 pb-3">
        <div className="flex items-center gap-2 mb-2">
          <div className="h-5 w-5 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
            <span className="text-[10px] text-primary font-medium">
              {shipment.leads?.name?.substring(0, 2).toUpperCase() || 'UN'}
            </span>
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-xs text-foreground block truncate">
              {shipment.leads?.name || 'Unknown Customer'}
            </span>
          </div>
        </div>

        <div className="text-xs text-muted-foreground mb-2 truncate flex flex-col gap-1">
          <span>Carrier: {shipment.carrier || 'Not assigned'}</span>
          <span>Tracking: {shipment.tracking_number || 'Not assigned'}</span>
          {marketplaceMetadata(shipment.metadata) && <span>External courier: {metadataText(asRecord(marketplaceMetadata(shipment.metadata)?.courier)?.name) || "Awaiting provider"}</span>}
        </div>

        {shipment.assignee_profile && (
          <div className="text-xs mb-2 pt-2 border-t flex justify-between items-center text-muted-foreground">
            <span className="font-medium text-foreground truncate">{shipment.assignee_profile.name}</span>
            {shipment.last_located_at && (
              <span className="text-[10px] shrink-0">
                {formatDistanceToNow(new Date(shipment.last_located_at), { addSuffix: true })}
              </span>
            )}
          </div>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-border">
          <div className="text-xs text-muted-foreground flex items-center">
            <Send className="h-3 w-3 mr-1" />
            {shipment.locations?.name || 'Store'}
          </div>
          <span className="text-[10px] text-muted-foreground">
            {format(new Date(shipment.created_at), 'MMM d')}
          </span>
        </div>
      </div>
    </Card>
  )
}
