'use client'

import { useLocalization } from '@/app/context/LocalizationContext'
import { TimesheetsSkeleton } from '@/app/attendance/components/attendance-skeletons'

export default function Loading() {
  const { t } = useLocalization()
  return <TimesheetsSkeleton label={t('attendance.timesheets.loading')} />
}
