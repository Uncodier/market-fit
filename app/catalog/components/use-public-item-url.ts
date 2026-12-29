"use client"

import { useSyncExternalStore } from "react"
import type { CatalogItem } from "@/app/types"
import { publicItemPath } from "../public-item"
import type { StorefrontChannel } from "../storefront-availability"

const subscribeOrigin = () => () => {}
const browserOrigin = () => window.location.origin
const serverOrigin = () => ""

export function usePublicItemUrl(item: CatalogItem | null, channel?: StorefrontChannel) {
  const origin = useSyncExternalStore(subscribeOrigin, browserOrigin, serverOrigin)
  const path = item && publicItemPath(item, channel)
  if (!path || !origin) return null
  const url = new URL(path, origin)
  if (url.hostname === "app.makinari.com") url.hostname = "www.makinari.com"
  return url.href
}