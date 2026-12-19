import type { ReactNode } from 'react'
import { SectionCardFooter } from '@/app/components/ui/section-card'

export function LicenseCardFooter({ label, detail, children }: { label: string; detail?: ReactNode; children?: ReactNode }) {
  return <SectionCardFooter role="group" aria-label={label} className="flex-col items-stretch gap-3 sm:flex-row sm:flex-wrap sm:items-center">
    {detail && <div className="text-sm leading-relaxed text-muted-foreground sm:mr-auto">{detail}</div>}
    {children}
  </SectionCardFooter>
}