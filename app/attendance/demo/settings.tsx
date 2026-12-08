import { SectionCard, SectionCardHeader, SectionCardContent } from '@/app/components/ui/section-card'
import type { AttendanceDemo } from './fixture'
import { DemoNotice } from './collections'
import { useLocalization } from '@/app/context/LocalizationContext'

export function DemoSettings({ demo }: { demo:AttendanceDemo }) {
  const { t } = useLocalization()
  return <div className="mx-auto max-w-5xl space-y-6 px-4 py-8 md:px-12">
    <h2 className="text-lg font-semibold">{t('attendance.demo.settings')}</h2>
    <DemoNotice />
    <SectionCard><SectionCardHeader title={t('attendance.demo.policy')} description={t('attendance.demo.policyHint')} />
      <SectionCardContent><dl className="divide-y text-sm">{demo.workforce.branches.map(branch => <div key={branch.id} className="grid gap-1 py-3 md:grid-cols-2">
        <dt className="font-medium">{branch.name}</dt><dd>{t('attendance.demo.sameBranch')}</dd>
      </div>)}</dl></SectionCardContent>
    </SectionCard>
    <SectionCard><SectionCardHeader title={t('attendance.demo.clockAccess')} description={t('attendance.demo.clockHint')} /></SectionCard>
  </div>
}