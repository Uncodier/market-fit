"use client"

import { useSearchParams } from "next/navigation"
import { DetailViewControls } from "@/app/components/navigation/DetailViewControls"
import { TopBarActionPortal } from "@/app/components/navigation/topbar-primary-actions"
import { useOptionalSite } from "@/app/context/SiteContext"
import { getRecordNeighbors } from "../../lib/record-navigation"
import { ChevronRight } from "@/app/components/ui/icons"
import { NavigationLink } from "@/app/components/navigation/NavigationLink"

export function RecordBreadcrumbActions({ recordId, siteId, isSaving, title, category }: {
  recordId: string
  siteId: string
  isSaving: boolean
  title?: string
  category?: { id: string; name: string }
}) {
  const params = useSearchParams()
  const viewKey = params?.get("recordView")
  const origin = category?.id === params?.get("category") ? category : undefined
  const site = useOptionalSite()
  if (site?.isLoading || site?.currentSite?.id !== siteId) return null

  const neighbors = viewKey ? getRecordNeighbors(siteId, recordId, viewKey, origin?.id) : null

  return <>
    {title && <TopBarActionPortal slotId={`record-breadcrumb-${recordId}`}>
      {origin && <li className="flex min-w-0 items-center">
        <ChevronRight aria-hidden className="mx-1 size-4 shrink-0 text-muted-foreground" />
        <NavigationLink href={`/records?${new URLSearchParams({ category: origin.id })}`} className="truncate font-semibold text-muted-foreground hover:text-foreground md:text-xl">{origin.name}</NavigationLink>
      </li>}
      <li className="flex min-w-0 items-center">
        <ChevronRight aria-hidden className="mx-1 size-4 shrink-0 text-muted-foreground" />
        <h1 aria-current="page" className="truncate text-lg font-semibold md:text-2xl">{title}</h1>
      </li>
    </TopBarActionPortal>}
    {neighbors && <TopBarActionPortal slotId="record-breadcrumb-actions">
      <DetailViewControls neighbors={neighbors} disabled={isSaving} />
    </TopBarActionPortal>}
  </>
}
