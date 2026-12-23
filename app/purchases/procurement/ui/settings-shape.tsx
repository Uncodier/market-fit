import { Skeleton } from '@/app/components/ui/skeleton'
import { SectionCard, SectionCardContent, SectionCardFrameFooter, SectionCardHeader } from '@/app/components/ui/section-card-frame'

export function PortalSettingsShape({ label = "Loading" }: { label?: string }) {
  return <div role="status" aria-label={label} aria-busy="true" data-portal-settings-skeleton>
    <SectionCard aria-hidden="true">
      <SectionCardHeader><Skeleton className="h-6 w-48 max-w-full" /><Skeleton className="mt-2 h-4 w-full" /><Skeleton className="mt-1 h-4 w-2/3" /></SectionCardHeader>
      <SectionCardContent>
        <Skeleton className="h-4 w-40" />
        <div className="flex items-center gap-2"><Skeleton className="h-5 w-5" /><Skeleton className="h-4 w-56 max-w-full" /></div>
        <Skeleton className="h-4 w-3/4" /><Skeleton className="h-10 w-full" />
      </SectionCardContent>
      <SectionCardFrameFooter><Skeleton className="h-9 w-48 rounded-full" /></SectionCardFrameFooter>
    </SectionCard>
  </div>
}

export function ProcurementSettingsShape({ includePortal = true, label = "Loading", portalLabel }: { includePortal?: boolean; label?: string; portalLabel?: string }) {
  return <div className="space-y-6" data-procurement-settings-skeleton>
    {includePortal && <PortalSettingsShape label={portalLabel} />}
    <div role="status" aria-label={label} aria-busy="true" className="space-y-6">
      {[6, 2, 4].map((fields, index) => <SectionCard key={index} aria-hidden="true" data-policy-settings-skeleton>
        <SectionCardHeader><Skeleton className="h-6 w-56 max-w-full" /><Skeleton className="mt-2 h-4 w-3/4" /></SectionCardHeader>
        <SectionCardContent>
          <div className="grid gap-4 sm:grid-cols-2">{Array.from({ length: fields }, (_, field) => <div key={field} className="space-y-2">
            <Skeleton className="h-4 w-32" /><Skeleton className="h-10 w-full" />
          </div>)}</div>
          {index === 0 && <div className="flex items-center gap-2"><Skeleton className="h-5 w-5" /><Skeleton className="h-4 w-2/3" /></div>}
        </SectionCardContent>
        <SectionCardFrameFooter><Skeleton className="h-9 w-32 rounded-full" /></SectionCardFrameFooter>
      </SectionCard>)}
    </div>
  </div>
}
