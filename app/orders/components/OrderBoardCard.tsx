import type { ComponentProps } from "react"
import type { OrderWithRelations } from "../types"
import { Card, CardContent } from "@/app/components/ui/card"
import { Clock, Calendar, MapPin, Store, Truck } from "@/app/components/ui/icons"
import { cn } from "@/lib/utils"
import { useLocalization } from "@/app/context/LocalizationContext"
import { formatScheduledFor, scheduledForClassName } from "@/app/orders/format-scheduled-for"
import { formatOrderProductSummary, formatOrderTime } from "@/app/orders/order-list-description"
import { OrderActionsMenu } from "@/app/orders/components/OrderActionsMenu"
import { MarketplaceOrderControls } from "./MarketplaceOrderControls"
import { marketplaceMetadata, marketplaceCustomer } from "@/lib/marketplace/presentation"

export type OrderBoardActions = Omit<ComponentProps<typeof OrderActionsMenu>, "order" | "onOpen" | "triggerClassName">
type Translate = (key: string) => string

export function orderFulfillmentLabel(order: OrderWithRelations, t: Translate) {
  const method = order.fulfillment_method
  return method && method !== "none" ? t(`orders.kanban.fulfillment.${method}`) || method : null
}

export function orderSourceLabel(order: OrderWithRelations, t: Translate) {
  const source = order.sales?.source
  if (!source) return null
  return ["online", "shop", "marketplace"].includes(source) ? t("orders.kanban.sourceOnline") : t("orders.kanban.sourcePos")
}

export function formatCurrency(amount: number | null, currency = 'USD') {
  if (amount == null) return "-"
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount)
}

export function OrderBoardCard({ order, onOpen, isDragging, ...actions }: OrderBoardActions & {
  order: OrderWithRelations
  onOpen: (order: OrderWithRelations) => void
  isDragging?: boolean
}) {
  const { t } = useLocalization()
  const formatDate = (dateString: string | null) => {
    if (!dateString) return t('common.noDate') || "No date"
    return new Date(dateString).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
  }
  const providerCustomer = marketplaceCustomer(order.metadata);
  const external = Boolean(marketplaceMetadata(order.metadata));
  const leadName = order.leads?.name || providerCustomer.name;
  const leadContact = order.leads?.email || order.leads?.phone || providerCustomer.email || providerCustomer.phone;
  const hasNewItems = order.sale_order_items?.some((item) => item.status === 'new') || false;
  const scheduledLabel = formatScheduledFor(order.scheduled_for);
  const description = formatOrderProductSummary(order.sale_order_items);
  const createdTime = formatOrderTime(order.created_at);
  const fulfillmentLabel = orderFulfillmentLabel(order, t)
  const sourceLabel = orderSourceLabel(order, t)
  const FulfillmentIcon =
    order.fulfillment_method === "ship"
      ? Truck
      : order.fulfillment_method === "pickup"
        ? Store
        : MapPin;

  return (
    <Card
      className={cn(
        "mb-3 cursor-pointer transition-all duration-200 border-border/60 hover:border-primary/40 relative group select-none",
        isDragging ? "shadow-lg border-primary/50" : "shadow-sm hover:shadow-md",
        hasNewItems && "bg-amber-50/40 dark:bg-amber-500/5"
      )}
      onClick={() => onOpen(order)}
    >
      <OrderActionsMenu
        order={order}
        onOpen={onOpen}
        {...actions}
        triggerClassName="absolute right-2 top-2 z-10 h-7 w-7 bg-background/90 opacity-100 shadow-sm transition-opacity md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100 data-[state=open]:opacity-100"
      />
      <CardContent className="p-3 space-y-2.5">
        <MarketplaceOrderControls order={order} />
        <div className="flex justify-between items-start gap-2 pr-7">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold leading-tight group-hover:text-primary transition-colors truncate">
              {order.order_number}
            </h3>
          </div>
          <div className="flex flex-shrink-0 items-center gap-1.5">
            <span className="font-semibold text-[13px] text-foreground">
              {formatCurrency(order.total, order.currency)}
            </span>
            {order.sales?.status && (
              <span className={cn(
                "text-[11px] font-medium",
                order.sales.status !== 'cancelled' && Number(order.sales.amount_due || 0) === 0
                  ? "text-emerald-700 dark:text-emerald-400"
                  : "text-amber-700 dark:text-amber-400"
              )}>
                {external ? "Payment handled externally" : order.sales.status !== 'cancelled' && Number(order.sales.amount_due || 0) === 0
                  ? t('orders.kanban.paid')
                  : t('orders.kanban.unpaid')}
              </span>
            )}
          </div>
        </div>

        {(leadName || leadContact) && (
          <p className="flex w-full min-w-0 items-center gap-1.5">
            {leadName && (
              <span className="truncate text-sm text-foreground">{leadName}</span>
            )}
            {leadName && leadContact && (
              <span className="shrink-0 text-muted-foreground/50">·</span>
            )}
            {leadContact && (
              <span className="truncate text-[11px] text-muted-foreground">{leadContact}</span>
            )}
          </p>
        )}

        {description && (
          <p className="w-full text-[11px] leading-snug text-muted-foreground line-clamp-2">
            {description}
          </p>
        )}

        <div className="space-y-1.5 border-t border-border/40 pt-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5 overflow-hidden text-[11px] text-muted-foreground">
              <Calendar className="h-3 w-3 opacity-70 flex-shrink-0" />
              <span className="whitespace-nowrap">{formatDate(order.created_at)}</span>
              {createdTime && (
                <>
                  <span className="opacity-40">·</span>
                  <span className="whitespace-nowrap">{createdTime}</span>
                </>
              )}
              {sourceLabel && (
                <>
                  <span className="opacity-40">·</span>
                  <span className="truncate">
                    {sourceLabel}
                  </span>
                </>
              )}
            </div>
            {fulfillmentLabel && (
              <span
                aria-label={fulfillmentLabel}
                title={fulfillmentLabel}
                className="ml-auto shrink-0"
              >
                <FulfillmentIcon className="h-3.5 w-3.5" />
              </span>
            )}
          </div>
          {scheduledLabel && (
            <div
              className={cn(
                "flex items-center gap-1 text-[11px] font-medium",
                scheduledForClassName(order.scheduled_for)
              )}
            >
              <Clock className="h-3 w-3 shrink-0" />
              <span className="sr-only">{t("orders.kanban.scheduled") || "Scheduled"} </span>
              <span className="whitespace-nowrap">{scheduledLabel}</span>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
