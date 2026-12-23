import { SectionCard, SectionCardHeader } from "@/app/components/ui/section-card-frame"
import { Skeleton } from "@/app/components/ui/skeleton"
import { ADS_SETTINGS_TAB } from "./ads-settings-config"

export function AdsConnectorsShape({ label = "Loading" }: { label?: string }) {
  return <div role="status" aria-label={label} aria-busy="true" data-settings-skeleton={ADS_SETTINGS_TAB}>
    <div aria-hidden="true" className="space-y-4 motion-reduce:[&_.animate-pulse]:animate-none">
      <div className="mb-6 space-y-2">
        <Skeleton className="h-7 w-44 max-w-full" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      {[0, 1, 2].map(index => <SectionCard key={index}>
        <SectionCardHeader className="flex flex-row items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Skeleton className="size-10 shrink-0 rounded-full" />
            <div className="min-w-0 space-y-2">
              <Skeleton className="h-5 w-28 max-w-full" />
              <Skeleton className="h-3 w-36 max-w-full" />
            </div>
          </div>
          <Skeleton className="h-8 w-20 shrink-0 rounded-full" />
        </SectionCardHeader>
      </SectionCard>)}
    </div>
  </div>
}
