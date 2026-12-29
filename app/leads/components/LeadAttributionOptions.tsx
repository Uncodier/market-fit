"use client"

import { createContext } from "react"
import type { Campaign } from "@/app/types"
import type { Segment } from "../types"

// Both pages already load these lists. Only the open dialog needs to consume them.
export const LeadAttributionOptions = createContext<{
  segments: (Segment & { url?: string | null })[]
  campaigns: Pick<Campaign, "id" | "title" | "siteId">[]
}>({ segments: [], campaigns: [] })