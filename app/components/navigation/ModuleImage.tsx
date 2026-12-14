"use client"

import { useState } from "react"
import type { WorkspaceArea } from "@/app/config/navigation-areas"
import {
  FULL_SIZE_MODULE_IMAGE_KEYS,
  getModuleImageUrl,
} from "@/app/config/module-icon-catalog"
import { cn } from "@/lib/utils"
import { NAV_ITEM_ICON, AREA_ICON } from "@/app/config/module-visuals"

interface ModuleImageProps {
  area: WorkspaceArea
  itemKey: string
  title: string
  className?: string
  imageClassName?: string
  loading?: "eager" | "lazy"
}

export function ModuleImage({
  area,
  itemKey,
  title,
  className,
  imageClassName,
  loading = "lazy",
}: ModuleImageProps) {
  const src = getModuleImageUrl(area, itemKey === "suppliers" ? "leads" : itemKey, title)
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const isFullSize = FULL_SIZE_MODULE_IMAGE_KEYS.has(itemKey)
  const FallbackIcon = NAV_ITEM_ICON[itemKey] ?? AREA_ICON[area]

  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 overflow-hidden [corner-shape:squircle]",
        !isFullSize && "bg-muted/50",
        className,
      )}
    >
      {src && src !== failedSrc ? (
        <img
          src={src}
          alt={`${title} app icon`}
          width={256}
          height={256}
          loading={loading}
          decoding="async"
          draggable={false}
          className={cn(
            "h-full w-full dark:brightness-[0.82]",
            isFullSize ? "object-contain" : "object-cover",
            itemKey === "suppliers" && "hue-rotate-60",
            imageClassName,
          )}
          onError={() => setFailedSrc(src)}
        />
      ) : <span role="img" aria-label={`${title} app icon`} className="flex h-full w-full items-center justify-center text-foreground/80">
        <FallbackIcon className="h-1/2 w-1/2" aria-hidden={true} />
      </span>}
    </span>
  )
}
