"use client"

import { useState } from "react"
import { User } from "@/app/components/ui/icons"
import { MenuAvatar } from "@/app/components/ui/menu-avatar"
import { getModuleImageUrl } from "@/app/config/module-icon-catalog"
import { cn } from "@/lib/utils"
import { SIDEBAR_ICON_CLASS } from "./sidebar-metrics"

function AvatarLayer({ src, className }: { src: string; className?: string }) {
  const [loaded, setLoaded] = useState(false)

  return <img src={src} alt="" loading="eager" decoding="async" draggable={false}
    ref={(image) => {
      // The image may already be cached before hydration attaches onLoad.
      if (image?.complete && image.naturalWidth > 0) setLoaded(true)
    }}
    onLoad={() => setLoaded(true)} onError={() => setLoaded(false)}
    className={cn("absolute inset-0 h-full w-full bg-muted object-cover", loaded ? "opacity-100" : "opacity-0", className)}
  />
}

export function SidebarProfileAvatar({ src, title }: { src?: string; title: string }) {
  const artwork = getModuleImageUrl("settings", "profile", title)

  return <MenuAvatar role="img" aria-label={title} className={cn(SIDEBAR_ICON_CLASS, "items-center justify-center bg-muted text-muted-foreground")}>
    <User size={20} aria-hidden="true" />
    {artwork && <AvatarLayer src={artwork} className="dark:brightness-[0.82]" />}
    {src && <AvatarLayer key={src} src={src} />}
  </MenuAvatar>
}