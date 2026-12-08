import type { ReactNode } from 'react'
import type messages from '@/app/context/locales/screens/attendance-timesheets-en.json'
import { useLocalization } from '@/app/context/LocalizationContext'
import { SectionCard, SectionCardContent, SectionCardHeader } from '@/app/components/ui/section-card'

type ShortKey<T> = T extends `attendance.timesheets.${infer Key}` ? Key : never
type Key = ShortKey<keyof typeof messages>

export function useTimesheetCopy() {
  const { locale, t } = useLocalization()
  return { locale, text: (key: Key, params?: Record<string, string | number>) => t(`attendance.timesheets.${key}`, params) }
}

export function TimesheetSection({ id, title, description, children }: {
  id: string; title: string; description: string; children: ReactNode
}) {
  return <section id={id} aria-labelledby={`${id}-heading`} className="min-w-0 scroll-mt-40">
    <SectionCard>
      <SectionCardHeader className="px-4 py-3">
        <h2 id={`${id}-heading`} className="font-semibold tracking-tight">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </SectionCardHeader>
      <SectionCardContent className="grid min-w-0 gap-3 space-y-0 px-4 pb-4 text-sm [&_label]:grid [&_label]:min-w-0 [&_label]:gap-1">{children}</SectionCardContent>
    </SectionCard>
  </section>
}
