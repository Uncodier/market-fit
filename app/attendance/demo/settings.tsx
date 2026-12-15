import { SectionCard, SectionCardHeader, SectionCardContent } from '@/app/components/ui/section-card'
import type { AttendanceDemo } from './fixture'
import { useLocalization } from '@/app/context/LocalizationContext'
import { SettingsContentLayout } from '@/app/settings/settings-content-layout'

export function DemoSettings({ demo }: { demo:AttendanceDemo }) {
  const { t } = useLocalization()
  const sections = [
    { id: 'attendance-policy', title: t('attendance.demo.policy') },
    { id: 'attendance-clock-access', title: t('attendance.demo.clockAccess') },
  ]
  return <SettingsContentLayout sections={sections}><div className="space-y-6">
    <h2 className="text-lg font-semibold">{t('attendance.demo.settings')}</h2>
    <SectionCard id="attendance-policy"><SectionCardHeader title={t('attendance.demo.policy')} description={t('attendance.demo.policyHint')} />
      <SectionCardContent><dl className="divide-y text-sm">{demo.workforce.branches.map(branch => <div key={branch.id} className="grid gap-1 py-3 md:grid-cols-2">
        <dt className="font-medium">{branch.name}</dt><dd>{t('attendance.demo.sameBranch')}</dd>
      </div>)}</dl></SectionCardContent>
    </SectionCard>
    <SectionCard id="attendance-clock-access"><SectionCardHeader title={t('attendance.demo.clockAccess')} description={t('attendance.demo.clockHint')} /></SectionCard>
  </div></SettingsContentLayout>
}