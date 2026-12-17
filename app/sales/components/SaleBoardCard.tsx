import { DueDateSummary } from "@/app/components/finance/DueDateSummary"
import type { DraggableProvided } from "@hello-pangea/dnd"
import { Card } from "@/app/components/ui/card"
import { Badge } from "@/app/components/ui/badge"
import { cn } from "@/lib/utils"
import type { Sale } from "@/app/types"
import type { SalesListRow } from "../sales-list-row"
import { formatCurrency } from "@/app/components/dashboard/campaign-revenue-donut"
import { format } from "date-fns"
import { Button } from "@/app/components/ui/button"
import { CreditCard, ExternalLink, MoreVertical, Printer } from "@/app/components/ui/icons"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/app/components/ui/dropdown-menu"

// Source colors for sales
const SOURCE_STYLES: Partial<Record<Sale["source"], string>> = {
  retail: "bg-blue-50 text-blue-700 hover:bg-blue-50 border-blue-200",
  online: "bg-indigo-50 text-indigo-700 hover:bg-indigo-50 border-indigo-200"
}

const formatDate = (dateString: string) => {
  try {
    return format(new Date(dateString), 'MMM d, yyyy')
  } catch {
    return dateString
  }
}

export function SaleBoardCard({ sale, onOpen, onRegisterPayment, onPrintSale, drag, isDragging }: {
  sale: SalesListRow
  onOpen: (sale: Sale) => void
  onPrintSale: (sale: Sale) => void
  onRegisterPayment: (sale: Sale) => void
  drag?: DraggableProvided
  isDragging?: boolean
}) {
  return (
    <Card
      ref={drag?.innerRef}
      {...drag?.draggableProps}
      {...drag?.dragHandleProps}
      className={cn(
        "group relative mb-3 cursor-pointer overflow-hidden transition-shadow duration-200 hover:shadow-md",
        isDragging
          ? 'shadow-lg dark:shadow-black/20 border-primary/20'
          : ''
      )}
      onClick={event => { event.preventDefault(); onOpen(sale) }}
    >
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Sale actions"
            title="Sale actions"
            className="absolute right-2 top-2 z-10 h-7 w-7 bg-background/90 opacity-100 shadow-sm transition-opacity md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100 data-[state=open]:opacity-100"
            onClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <MoreVertical className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <DropdownMenuItem
            className="cursor-pointer"
            onSelect={() => onOpen(sale)}
          >
            <ExternalLink className="mr-2 h-4 w-4" />
            Open
          </DropdownMenuItem>
          {sale.amount_due > 0 && sale.status !== "cancelled" && (
            <DropdownMenuItem
              className="cursor-pointer"
              onSelect={() => onRegisterPayment(sale)}
            >
              <CreditCard className="mr-2 h-4 w-4" />
              Register payment
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            className="cursor-pointer"
            onSelect={() => onPrintSale(sale)}
          >
            <Printer className="mr-2 h-4 w-4" />
            Print
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {/* Title Section */}
      <div className="p-3 pb-2">
        <div className="mb-2 line-clamp-2 pr-8 text-sm font-medium">
          {sale.title}
        </div>
        <div className="flex items-center gap-2 mb-2">
          <Badge className={`${SOURCE_STYLES[sale.source]} text-[10px]`}>
            {sale.source}
          </Badge>
          {sale.segmentId && (
            <Badge
              variant="secondary"
              className="text-[10px]"
              title={sale.segmentName || "Unknown Segment"}
            >
              {sale.segmentName || "Unknown Segment"}
            </Badge>
          )}
        </div>
      </div>

      {/* Content Section */}
      <div className="px-3 pb-3">
        {/* Product Info */}
        <div className="text-xs text-muted-foreground mb-2">
          {sale.productName}
        </div>

        {/* Lead Info */}
        {sale.leadId && sale.leadName && (
          <div className="flex items-center gap-2 mb-3">
            <div className="h-5 w-5 rounded-full bg-primary/10 flex items-center justify-center">
              <span className="text-[10px] text-primary font-medium">
                {sale.leadName.substring(0, 2).toUpperCase()}
              </span>
            </div>
            <span className="text-xs text-muted-foreground truncate">
              {sale.leadName}
            </span>
          </div>
        )}

        {/* Footer Section */}
        <div className="flex items-center justify-between pt-2 border-t border-border/50">
          <div className="text-sm font-medium">
            {formatCurrency(sale.amount)}
            {sale.amount_due > 0 && (
              <span className="text-primary ml-1 text-xs">
                ({formatCurrency(sale.amount_due)} due)
              </span>
            )}
          </div>
          <span className="text-[10px] text-muted-foreground">
            {formatDate(sale.saleDate)}
            <DueDateSummary value={sale.dueDate} />
          </span>
        </div>
      </div>
    </Card>
  )
}
