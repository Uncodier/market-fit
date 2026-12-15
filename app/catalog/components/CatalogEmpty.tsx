"use client"

import { EmptyCard } from "@/app/components/ui/empty-card"
import { Archive } from "@/app/components/ui/icons"
import { useLocalization } from "@/app/context/LocalizationContext"
import { collectionEmptyCopy } from "@/app/components/commerce/collection-empty-copy"

export type CatalogEmptyState = "active" | "archived" | "filtered" | "page"

export function CatalogEmpty({ state, fill }: { state: CatalogEmptyState; fill?: boolean }) {
  const { locale, t } = useLocalization()
  const copy = collectionEmptyCopy(locale)
  const [title, description] = state === "filtered"
    ? [copy.catalogNoMatches, copy.tryFilters]
    : state === "archived"
      ? [copy.catalogArchived, copy.catalogArchivedDescription]
      : state === "page"
        ? [copy.noRowsOnPage, copy.browsePages]
        : [t("catalog.empty.title") || "No items found", copy.catalog]

  return <EmptyCard fill={fill} icon={<Archive />} title={title} description={description} />
}