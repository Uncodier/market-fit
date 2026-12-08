'use client'

import { useLocalization } from '@/app/context/LocalizationContext'
import { AttendanceSettingsSkeleton } from '@/app/attendance/components/attendance-skeletons'

export default function Loading() {
  const { t } = useLocalization()
  return <AttendanceSettingsSkeleton label={t('attendance.settings.kiosk.loading')} />
}
