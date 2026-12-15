'use client'

import { useLocalization } from '@/app/context/LocalizationContext'
import { AttendanceCollectionSkeleton } from '@/app/attendance/components/attendance-skeletons'

export default function Loading() {
  const { t } = useLocalization()
  return <AttendanceCollectionSkeleton label={t('attendance.home.loading')} />
}
