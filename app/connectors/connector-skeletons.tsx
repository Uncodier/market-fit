"use client"

import type { ReactNode } from "react"
import { SectionCard, SectionCardContent, SectionCardFooter, SectionCardHeader } from "@/app/components/ui/section-card"
import { Skeleton } from "@/app/components/ui/skeleton"
import { stickyHeaderBorderClassName } from "@/app/components/ui/sticky-header-styles"
import { useLocalization } from "@/app/context/LocalizationContext"
import { cn } from "@/lib/utils"

import { ConnectorCatalogueShape } from "./catalogue-shape"
export { connectorGridClassName, connectorCatalogueBodyClassName, ConnectorDomainRowsSkeleton } from "./catalogue-shape"

export const connectorDetailBodyClassName = "mx-auto max-w-5xl space-y-6 px-4 py-8 lg:px-8"
export const connectorDetailToolbarClassName = "flex w-full min-w-0 flex-wrap items-center gap-2 py-3 sm:gap-3"
export const connectorAccountControlClassName = "w-full sm:w-60"

function LoadingStatus({ children, message = "connectors.loading" }: { children: ReactNode; message?: string }) {
  const { t } = useLocalization()
  return <div role="status" className="min-w-0 flex-1">
    <span className="sr-only">{t(message)}</span>
    <div aria-hidden="true" className="motion-reduce:[&_.animate-pulse]:animate-none">{children}</div>
  </div>
}

export function ConnectorAccountSkeleton() {
  return <Skeleton aria-hidden="true" data-testid="connector-account-skeleton"
    className={cn("h-10 motion-reduce:animate-none md:h-9 md:rounded-full", connectorAccountControlClassName)} />
}

function DetailToolbarSkeleton() {
  return <div className={`flex min-h-[var(--workspace-header-height)] items-center px-4 lg:px-8 ${stickyHeaderBorderClassName}`}>
    <div className={connectorDetailToolbarClassName}>
      <div className="flex h-8 shrink-0 items-center gap-2 rounded-full bg-muted/30 px-2">
        <Skeleton className="h-6 w-16 rounded-full" />
        <Skeleton className="h-3 w-12 rounded-full" />
      </div>
      <Skeleton className="ml-auto h-10 w-10 shrink-0 rounded-full" />
      <ConnectorAccountSkeleton />
    </div>
  </div>
}

export function ConnectorCatalogueSkeleton({ fullPage = false }: { fullPage?: boolean }) {
  return <LoadingStatus><ConnectorCatalogueShape fullPage={fullPage} /></LoadingStatus>
}

function DetailCardSkeleton({ section, headingWidth, description = true, children, footer }: {
  section: string; headingWidth: string; description?: boolean; children: ReactNode; footer?: ReactNode
}) {
  return <SectionCard data-skeleton-section={section}>
    <SectionCardHeader>
      <Skeleton className={cn("h-6 max-w-full", headingWidth)} />
      {description && <div className="space-y-1">
        <Skeleton className="h-4 w-11/12" />
        <Skeleton className="h-4 w-2/5 sm:w-1/3" />
      </div>}
    </SectionCardHeader>
    {children}
    {footer}
  </SectionCard>
}

function AccessSummarySkeleton() {
  return <DetailCardSkeleton section="access" headingWidth="w-20">
    <SectionCardContent>
      <Skeleton className="h-4 w-4/5" />
    </SectionCardContent>
  </DetailCardSkeleton>
}

export function ConnectorDetailSkeleton({ fullPage = false }: { fullPage?: boolean }) {
  const summary = <div className="space-y-6" data-testid="connector-summary-skeleton">
    <DetailCardSkeleton section="overview" headingWidth="w-40">
      <SectionCardContent>
        <Skeleton className="h-12 w-12 rounded-xl" />
        <div className="flex gap-2">
          <Skeleton className="h-5 w-16 rounded-full" />
          <Skeleton className="h-5 w-20 rounded-full" />
        </div>
        <Skeleton className="h-5 w-56 max-w-full" />
        <Skeleton className="h-5 w-11/12" />
        <div className="space-y-1">
          <Skeleton className="h-5 w-3/4" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </SectionCardContent>
    </DetailCardSkeleton>
    <DetailCardSkeleton section="connection" headingWidth="w-32" footer={
      <SectionCardFooter className="flex-wrap">
        <Skeleton className="h-8 w-36 max-w-full rounded-full" />
        <Skeleton className="h-8 w-40 max-w-full rounded-full" />
      </SectionCardFooter>
    }>
      <SectionCardContent>
        <div className="space-y-3">
          <Skeleton className="h-5 w-64 max-w-full rounded-full" />
          <Skeleton className="h-4 w-11/12" />
        </div>
      </SectionCardContent>
    </DetailCardSkeleton>
    <AccessSummarySkeleton />
    <DetailCardSkeleton section="related-skills" headingWidth="w-32">
      <SectionCardContent><Skeleton className="h-4 w-40 max-w-full" /></SectionCardContent>
    </DetailCardSkeleton>
    <DetailCardSkeleton section="activity" headingWidth="w-24" description={false}>
      <SectionCardContent>
        <Skeleton className="h-4 w-52 max-w-full" />
        <Skeleton className="h-3 w-3/4" />
      </SectionCardContent>
    </DetailCardSkeleton>
  </div>
  return <LoadingStatus>
    {fullPage ? <><DetailToolbarSkeleton /><div className={connectorDetailBodyClassName}><div className="mt-2">{summary}</div></div></> : summary}
  </LoadingStatus>
}

export function ConnectorToolsSkeleton() {
  return <LoadingStatus message="connectors.loadingTools"><div className="space-y-4">
    <Skeleton className="h-4 w-28" />
    <div className="space-y-3">
      <Skeleton className="h-5 w-24" />
      {[0, 1, 2].map(key => <div key={key} className="space-y-2 rounded-lg border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Skeleton className="h-5 w-36 max-w-full" />
          <Skeleton className="h-5 w-24 rounded-full" />
        </div>
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-4 w-full" />
      </div>)}
    </div>
  </div></LoadingStatus>
}

export function ConnectorToolsNavSkeleton() {
  return <div aria-hidden="true" className="hidden w-[240px] shrink-0 space-y-2 motion-reduce:[&_.animate-pulse]:animate-none xl:block">
    <Skeleton className="mb-3 h-3 w-24" />
    <Skeleton className="h-8 w-full" />
    <Skeleton className="h-8 w-full" />
  </div>
}

export function ConnectorAccessSkeleton() {
  return <LoadingStatus><AccessSummarySkeleton /></LoadingStatus>
}
