'use client'

import { useLocalization } from '@/app/context/LocalizationContext'
import { AttendanceSettingsSkeleton } from '@/app/attendance/components/attendance-skeletons'
import { SettingsContentLayout } from '@/app/settings/settings-content-layout'

export default function Loading() {
  const { t } = useLocalization()
  return <SettingsContentLayout><AttendanceSettingsSkeleton label={t('attendance.settings.kiosk.loading')} /></SettingsContentLayout>
}
