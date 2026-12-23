import { AttendanceSettingsSkeleton } from '@/app/attendance/components/attendance-skeletons'
import { Skeleton } from '@/app/components/ui/skeleton'
import { PayrollPanelSkeleton } from '@/app/payroll/skeletons'
import { ADS_SETTINGS_TAB } from '@/app/settings/ads-settings-config'
import { SettingsFormShape, SettingsHeading } from '@/app/settings/settings-form-shape'
import { resolveSettingsSegment } from '@/app/settings/settings-navigation'
import styles from '@/app/settings/settings-workspace-layout.module.css'

import { AdsConnectorsShape } from '@/app/settings/ads-connectors-shape'
import { ProcurementSettingsShape } from '@/app/purchases/procurement/ui/settings-shape'

function SettingsBody({ segment }: { segment: string }) {
  switch (segment) {
    case 'attendance': return <AttendanceSettingsSkeleton label="Loading" />
    case 'payroll':
    case 'payroll-accounting': return <div className="grid gap-5"><SettingsHeading />
      <PayrollPanelSkeleton view={segment === 'payroll' ? 'settings' : 'ledger'} />
    </div>
    case 'tenders': return <ProcurementSettingsShape />
    case ADS_SETTINGS_TAB: return <AdsConnectorsShape />
    default: return <SettingsFormShape segment={segment} />
  }
}

export function SettingsShape({ tab, sidebar }: { tab: string | null; sidebar?: boolean }) {
  const segment = resolveSettingsSegment(tab) ?? 'general'
  return <div data-shell-settings={segment} className={`flex h-full min-w-0 ${styles.layout}`}>
    {sidebar && <div className={`shrink-0 space-y-2 border-r px-5 pt-6 ${styles.desktop}`}>
      <Skeleton className="mb-4 h-4 w-24" />
      {Array.from({ length: 10 }, (_, i) => <div key={i} className="flex h-9 items-center gap-3">
        <Skeleton className="size-6" /><Skeleton className="h-3 w-28" />
      </div>)}
    </div>}
    <div className="min-w-0 flex-1">
      {sidebar && <div className={`px-4 pt-4 ${styles.mobile}`}><Skeleton className="h-11 w-40 rounded-full" /></div>}
      <div className={`mx-auto px-4 py-8 md:px-16 ${segment.startsWith('payroll') ? 'max-w-[1400px]' : 'max-w-[880px]'}`}>
        <SettingsBody segment={segment} />
      </div>
    </div>
  </div>
}
