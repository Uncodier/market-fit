"use client"

import { SettingsFormShape, SettingsHeading } from "./settings-form-shape"
import { Skeleton } from '@/app/components/ui/skeleton'
import { useProcurementI18n } from '@/app/purchases/procurement/i18n/use-procurement-i18n'
import { PayrollPanelSkeleton } from '@/app/payroll/skeletons'
import { AttendanceSettingsSkeleton } from '@/app/attendance/components/attendance-skeletons'
import { ProcurementSettingsSkeleton } from '@/app/purchases/procurement/ui/settings-skeleton'
import { AdsConnectorsLoading } from './ads-connectors-loading'
import { ADS_SETTINGS_TAB } from './ads-settings-config'

export function SettingsFormSkeleton({ segment = 'general' }: { segment?: string }) {
  const { t } = useProcurementI18n()
  if (segment === ADS_SETTINGS_TAB) return <AdsConnectorsLoading />
  if (segment === 'tenders' || segment === 'procurement') return <ProcurementSettingsSkeleton />
  if (segment === 'attendance') return <AttendanceSettingsSkeleton label={t('procurement.common.loadingContent')}/>
  if (segment === 'payroll' || segment === 'payroll-accounting') return <div data-settings-skeleton={segment} className="grid min-w-0 gap-5 motion-reduce:[&_.animate-pulse]:animate-none">
    <div aria-hidden="true" className="space-y-4"><SettingsHeading />{segment==='payroll' && <Skeleton className="h-4 w-48 max-w-full"/>}</div>
    <PayrollPanelSkeleton view={segment==='payroll'?'settings':'ledger'} label={t('procurement.common.loadingContent')}/>
  </div>
  return <SettingsFormShape segment={segment} label={t('procurement.common.loadingContent')} />
}
