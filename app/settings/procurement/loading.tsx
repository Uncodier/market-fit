import { ProcurementSettingsSkeleton } from '@/app/purchases/procurement/ui/settings-skeleton'
import { SettingsContentLayout } from '@/app/settings/settings-content-layout'
export default function Loading() {
  return <SettingsContentLayout><ProcurementSettingsSkeleton /></SettingsContentLayout>
}