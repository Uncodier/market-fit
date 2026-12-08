'use client'

import type { ReactNode } from 'react'
import { Card, CardContent, CardHeader } from '@/app/components/ui/card'
import { Lock } from '@/app/components/ui/icons'
import { ModuleImage } from '@/app/components/navigation/ModuleImage'
import { useLocalization } from '@/app/context/LocalizationContext'

export function useClockText() {
  const { t, locale } = useLocalization()
  const text = (key: string, params?: Record<string, string>) => t(`attendance.clock.${key}`, params)
  const stateLabel = (state: string) => text(`state.${['active', 'pending', 'rejected', 'deactivated', 'approved', 'pending_adjustment'].includes(state) ? state : 'unknown'}`)
  const timestamp = (instant: string, zone?: string) => new Date(instant).toLocaleString(locale, { timeZone: zone, dateStyle: 'medium', timeStyle: 'medium' })
  return { text, stateLabel, timestamp }
}

export function ClockCard({ titleKey, children }: { titleKey: string; children: ReactNode }) {
  const { text } = useClockText()
  return <main className="mx-auto w-full max-w-xl px-3 py-6 sm:px-6 sm:py-10">
    <Card className="overflow-hidden"><CardHeader className="gap-1 border-b px-4 py-4 sm:px-6">
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Lock size={14} aria-hidden={true} />{text('private')}</div>
      <div className="flex items-center gap-3"><span aria-hidden="true" className="inline-flex"><ModuleImage area="operations" itemKey="personalClock" title={text(titleKey)} loading="eager" className="size-10 rounded-xl" /></span><h1 className="text-2xl font-semibold tracking-tight">{text(titleKey)}</h1></div>
    </CardHeader><CardContent className="grid gap-4 px-4 py-4 text-sm sm:px-6">{children}</CardContent></Card>
  </main>
}
