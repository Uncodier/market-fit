'use client'

import { Button } from '@/app/components/ui/button'
import { CalendarCheck } from '@/app/components/ui/icons'
import { useLocalization } from '@/app/context/LocalizationContext'
import { useScreenAccess } from '@/app/context/ScreenAccessContext'
import { useSite } from '@/app/context/SiteContext'
import { NavigationLink } from './NavigationLink'

export function AttendanceTopBarAction() {
  const { currentSite, requestScope } = useSite()
  const access = useScreenAccess()
  const { t } = useLocalization()
  if (!currentSite || requestScope?.siteId !== currentSite.id || currentSite.id.startsWith('demo-') || !access.isReady || !access.isSiteAdmin || !access.canAccessNavKey('attendance')) return null
  const label = t('attendance.home.timesheets')
  return <Button asChild size="sm" className="h-9 gap-2 rounded-full">
    <NavigationLink href="/attendance/timesheets" aria-label={label} title={label}>
      <CalendarCheck className="size-4 shrink-0" aria-hidden /><span className="hidden sm:inline">{label}</span>
    </NavigationLink>
  </Button>
}