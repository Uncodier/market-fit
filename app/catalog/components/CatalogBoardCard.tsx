import type { DraggableProvided } from "@hello-pangea/dnd"
import type { CatalogItem } from "@/app/types"
import { Card } from "@/app/components/ui/card"
import { Badge } from "@/app/components/ui/badge"
import { Edit } from "@/app/components/ui/icons"
import { cn } from "@/lib/utils"
import { useLocalization } from "@/app/context/LocalizationContext"
import { resolveItemImage } from "@/app/lib/image-utils"
import { PromptImage } from "@/app/components/commerce/PromptImage"
import { DetailViewLink } from "@/app/components/navigation/DetailViewLink"

export function availabilityLabel(item: CatalogItem, t: (key: string) => string) {
  if (item.availability_mode === 'inventory') return t('catalog.status.inventory') || 'Inventory'
  if (item.availability_mode === 'always') return t('catalog.status.always') || 'Always'
  return t('catalog.status.manual') || 'Manual'
}

export function CatalogBoardCard({ item, siteId, paths, drag, isDragging }: {
  item: CatalogItem
  siteId?: string
  paths: () => string[]
  drag?: DraggableProvided
  isDragging?: boolean
}) {
  const { t } = useLocalization()
  return (
    <Card
      ref={drag?.innerRef}
      {...drag?.draggableProps}
      {...drag?.dragHandleProps}
      className={cn(
        "mb-3 transition-shadow duration-200 hover:shadow-md overflow-hidden bg-card",
        isDragging
          ? 'shadow-lg border-primary/20 z-50 relative'
          : '',
        item.status === 'archived' ? 'opacity-60' : ''
      )}
    >
      <div className="h-32 w-full bg-muted/30 relative flex-shrink-0">
        <PromptImage src={resolveItemImage(item)} alt={item.name} className="w-full h-full object-cover" />
      </div>
      <div className="p-3 pb-2">
        <div className="flex justify-between items-start mb-2">
          <div className="text-sm font-medium line-clamp-2 pr-2">
            {item.name}
          </div>
          <DetailViewLink
            href={`/catalog/${item.id}`} siteId={siteId}
            paths={paths}
            className="text-muted-foreground hover:text-muted-foreground shrink-0"
            onClick={e => e.stopPropagation()}
          >
            <Edit className="h-3 w-3" />
          </DetailViewLink>
        </div>
        {item.parent && (
          <div className="text-xs text-primary/80 font-medium mb-1 truncate">
            {t("catalog.variants.variantOf") || "Variant of:"} {item.parent.name}
          </div>
        )}
        {item.sku && (
          <div className="text-xs text-muted-foreground font-mono mb-2">
            {item.sku}
          </div>
        )}
      </div>

      <div className="px-3 pb-3">
        <div className="flex items-center justify-between mt-1">
          <span className="text-sm font-medium">
            {item.is_dynamic_price ? (
              <span className="text-sm">
                {item.lowest_sale_price != null || item.metadata?.dynamic_pricing?.min_price != null
                  ? `${t('catalog.dynamicPricing.from') || 'From '} ${new Intl.NumberFormat('en-US', { style: 'currency', currency: item.currency || 'USD' }).format(Number(item.metadata?.dynamic_pricing?.min_price ?? item.lowest_sale_price))}`
                  : (t('catalog.dynamicPricing.quote') || 'Quote')}
              </span>
            ) : item.target_sale_price != null
              ? new Intl.NumberFormat('en-US', { style: 'currency', currency: item.currency || 'USD' }).format(item.target_sale_price)
              : <span className="text-muted-foreground">-</span>
            }
          </span>
        </div>

        <div className="flex flex-wrap gap-2 mt-2">
          <Badge variant="secondary" className="capitalize text-[10px]">
            {availabilityLabel(item, t)}
          </Badge>
        </div>
      </div>
    </Card>
  )
}
