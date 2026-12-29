"use client"

import { useRef, useState } from "react"
import Link from "next/link"
import { toast } from "sonner"
import { Button } from "@/app/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/app/components/ui/dropdown-menu"
import { BarChart, Boxes, Copy, CopyPlus, ExternalLink, MoreHorizontal, Package, QrCode, Repeat, Store } from "@/app/components/ui/icons"
import { useOptionalPermissions } from "@/app/context/PermissionContext"
import { useOptionalScreenAccess } from "@/app/context/ScreenAccessContext"
import type { CatalogItem } from "@/app/types"
import { usePublicItemUrl } from "./use-public-item-url"
import { CloneCatalogItemDialog } from "./CloneCatalogItemDialog"

export function CatalogItemActions({ item, busy, activeTab, onTabChange }: {
  item: CatalogItem
  busy: boolean
  activeTab: string
  onTabChange: (tab: string) => void
}) {
  const [cloning, setCloning] = useState(false)
  const focusSalesOnClose = useRef(false)
  const permissions = useOptionalPermissions()
  const access = useOptionalScreenAccess()
  const canViewMovements = !access || (access.isReady && access.canAccessNavKey("inventoryMovements"))
  const canClone = !item.site_id.startsWith("demo-") && permissions?.can("insert") !== false
  const shop = usePublicItemUrl(item, "shop")
  const marketplace = usePublicItemUrl(item, "marketplace")
  const url = marketplace || shop
  const copyUrl = async (link: string) => {
    try {
      await navigator.clipboard.writeText(link)
      toast.success("URL copied to clipboard")
    } catch {
      toast.error("Failed to copy URL")
    }
  }
  const actionClass = "h-8 gap-1.5 px-2.5"

  return (
    <div className="flex max-w-full flex-wrap items-center gap-1 lg:max-w-[65%] lg:shrink-0 lg:justify-end">
      {url ? (
        <Button asChild variant="ghost" size="sm" className={actionClass}>
          <a href={url} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} />{shop && marketplace ? "View Marketplace" : "View public URL"}</a>
        </Button>
      ) : activeTab !== "channels" && (
        <Button variant="ghost" size="sm" className={actionClass} onClick={() => {
          onTabChange("channels")
          requestAnimationFrame(() => {
            const listing = document.getElementById("is_shop_listed")
            listing?.scrollIntoView?.({ block: "nearest" })
            listing?.focus()
          })
        }}>
          <Store size={15} />Manage listing
        </Button>
      )}
      {canClone && <Button variant="ghost" size="sm" data-permission="insert" className={actionClass}
        disabled={busy} onClick={() => setCloning(true)}>
        <CopyPlus size={15} />Clone
      </Button>}
      {canViewMovements && <Button asChild variant="ghost" size="sm" className={actionClass}>
        <Link href={`/inventory/movements?itemId=${encodeURIComponent(item.id)}`} prefetch={false}>
          <Repeat size={15} />Inventory movements
        </Link>
      </Button>}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="h-8 w-8 p-0" aria-label="More item actions">
            <MoreHorizontal size={16} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52" onCloseAutoFocus={event => {
          if (!focusSalesOnClose.current) return
          focusSalesOnClose.current = false
          event.preventDefault()
          const history = document.getElementById("catalog-sales-history")
          history?.focus({ preventScroll: true })
          history?.scrollIntoView?.({ block: "start" })
        }}>
          {url && <>
            {shop && marketplace && <DropdownMenuItem asChild>
              <a href={shop} target="_blank" rel="noopener noreferrer"><Store className="mr-2 h-4 w-4" />View Shop</a>
            </DropdownMenuItem>}
            <DropdownMenuItem onSelect={() => void copyUrl(url)}><Copy className="mr-2 h-4 w-4" />{shop && marketplace ? "Copy Marketplace URL" : "Copy public URL"}</DropdownMenuItem>
            {shop && marketplace && <DropdownMenuItem onSelect={() => void copyUrl(shop)}><Copy className="mr-2 h-4 w-4" />Copy Shop URL</DropdownMenuItem>}
            <DropdownMenuItem onSelect={() => onTabChange("marketplace")}><QrCode className="mr-2 h-4 w-4" />Share QR code</DropdownMenuItem>
            <DropdownMenuSeparator />
          </>}
          <DropdownMenuItem onSelect={() => onTabChange("inventory")}><Boxes className="mr-2 h-4 w-4" />Stock by location</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => {
            focusSalesOnClose.current = true
            onTabChange("channels")
          }}><BarChart className="mr-2 h-4 w-4" />Sales history</DropdownMenuItem>
          {item.parent_id && <DropdownMenuItem asChild>
            <Link href={`/catalog/${encodeURIComponent(item.parent_id)}`}><Package className="mr-2 h-4 w-4" />View parent item</Link>
          </DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
      {cloning && canClone && <CloneCatalogItemDialog item={item} onClose={() => setCloning(false)} />}
    </div>
  )
}