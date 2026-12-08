"use client"

import { InlineOptionSelector } from "@/app/components/ui/inline-option-selector"
import {
  Activity, ArrowDown, ArrowUp, CalendarCheck, CalendarDays, CalendarIcon, Clock, Eye, Flag, Heart, ListOrdered, MessageSquare,
  RotateCw, ShoppingCart, Star, ThumbsDown, ThumbsUp, TrendingDown, TrendingUp, Type, Wallet, type LucideIcon,
} from "@/app/components/ui/icons"

// Match stable sort keys, not labels, so a criterion keeps its icon across locales and screens.
const sortIcons: Record<string, LucideIcon | undefined> = {
  newest: CalendarDays, published: CalendarDays, oldest: Clock, updated_at: RotateCw, last_updated: RotateCw,
  due_date: CalendarIcon, deadline: CalendarCheck, nearest_due_date: CalendarCheck,
  dueDateNearest: CalendarCheck, dueDateOldest: CalendarIcon, priority: Flag, budget: Wallet, roi: TrendingUp,
  price_asc: TrendingUp, price_desc: TrendingDown, value_asc: TrendingUp, value_desc: TrendingDown,
  rate_desc: ThumbsUp, rate_asc: ThumbsDown, featured: Star, best_selling: ShoppingCart,
  title: Type, title_asc: ArrowUp, title_desc: ArrowDown, name_asc: ArrowUp, name_desc: ArrowDown,
  display_order: ListOrdered, status: Activity,
  engagement: Heart, views: Eye, comments: MessageSquare,
}

type SortOption<T extends string> = { value: T; label: string; icon?: LucideIcon }

export function SortDropdown<T extends string>({ sortBy, setSortBy, title = "Sort by", disabled, options = [
  { value: "newest" as T, label: "Newest" },
  { value: "oldest" as T, label: "Oldest" },
  { value: "updated_at" as T, label: "Updated" },
] }: {
  sortBy: T
  setSortBy: (value: T) => void
  title?: string
  disabled?: boolean
  options?: readonly SortOption<T>[]
}) {
  return <InlineOptionSelector kind="sort" label={title} collapsedIcon={ListOrdered} disabled={disabled}
    value={sortBy} onChange={setSortBy}
    options={options.map(option => ({ ...option, icon: option.icon ?? sortIcons[option.value] ?? ListOrdered }))} />
}
