'use client'

import { useId, useState } from 'react'
import { useLocalization } from '@/app/context/LocalizationContext'
import { Button } from '@/app/components/ui/button'
import { CustomSelect } from '@/app/components/ui/custom-select'
import { SectionCard, SectionCardContent, SectionCardFooter, SectionCardHeader } from '@/app/components/ui/section-card'
import { QrCode } from '@/app/components/ui/icons'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { LocationKioskTabs } from '@/app/components/settings/location-kiosk-tabs'
import { ShopKioskShareSkeleton } from '@/app/components/settings/ShopKioskShareSkeleton'
import { SettingsContentLayout } from '@/app/settings/settings-content-layout'
import { AttendanceGate } from '../components/attendance-workspace'
import { DemoSettings } from '../demo/settings'
import { useAttendanceBranches } from '../components/use-attendance-branches'
import { BranchSign } from '../branch-sign'
import { LiveDisplay } from '../live/display'
import { WorkforcePolicies } from '../policies/workforce-policies'

const copy = 'attendance.settings.kiosk.'

function Settings({ siteId, actorId }: { siteId: string; actorId: string }) {
  const { t } = useLocalization()
  const title = useId()
  const branches = useAttendanceBranches(actorId,siteId)
  const [kioskId, chooseKiosk] = useState('')
  // Selecting a kiosk must never implicitly change the scope of a policy edit.
  const [policyBranch, choosePolicyBranch] = useState('')
  const locations = branches.data ?? []
  const selected = locations.find(branch=>branch.id===kioskId) ?? locations[0]
  const showDisplay = !!selected && !branches.error
  const sections = [
    { id: 'attendance-kiosks', title: t(copy+'title') },
    ...(showDisplay ? [{ id: 'attendance-live-display', title: t('attendance.settings.live.title') }] : []),
    { id: 'attendance-policy', title: t('attendance.settings.policy.title') },
  ]
  return <SettingsContentLayout sections={sections}><div className="space-y-8">
    <section id="attendance-kiosks" aria-labelledby={title} className="min-w-0 space-y-4">
      <div><h2 id={title} className="flex items-center gap-2 text-lg font-semibold text-foreground"><QrCode className="size-5 text-muted-foreground" aria-hidden/>{t(copy+'title')}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t(copy+'hint')}</p></div>
      {branches.error ? <SectionCard>
        <SectionCardContent className="pt-5"><p role="alert" className="text-sm text-muted-foreground">{t('attendance.home.branchesError')}</p></SectionCardContent>
        <SectionCardFooter><Button type="button" size="sm" variant="outline" onClick={()=>void branches.mutate()}>{t('common.retry')}</Button></SectionCardFooter>
      </SectionCard> : !selected ? <SectionCard>
        <SectionCardContent className="pt-5">{!branches.data ? <ShopKioskShareSkeleton label={t(copy+'loading')} />
          : <p className="text-sm text-muted-foreground">{t(copy+'empty')} <NavigationLink className="underline" href="/settings?tab=company">{t('settings.tabs.company')}</NavigationLink></p>}
        </SectionCardContent>
      </SectionCard> : <LocationKioskTabs locations={locations} selected={selected.id} onSelect={chooseKiosk} label={t('attendance.home.branch')} labelledBy={title}>
        <BranchSign key={selected.id} siteId={siteId} locationId={selected.id} name={selected.name}/>
      </LocationKioskTabs>}
    </section>
    {showDisplay && <LiveDisplay key={selected.id} id="attendance-live-display" siteId={siteId} locationId={selected.id} branchName={selected.name} />}
    <SectionCard id="attendance-policy" role="region" aria-label={t('attendance.settings.policy.title')}>
      <SectionCardHeader title={t('attendance.settings.policy.title')} description={t('attendance.settings.policy.description')} />
      <SectionCardContent>
        <label className="grid max-w-sm gap-1.5 text-sm font-medium">{t(copy+'policyScope')}
          <CustomSelect value={policyBranch} onChange={event=>choosePolicyBranch(event.target.value)}>
            <option value="">{t(copy+'siteOrDepartment')}</option>
            {locations.map(location=><option key={location.id} value={location.id}>{location.name}</option>)}
          </CustomSelect>
        </label>
      </SectionCardContent>
      {(!policyBranch || (!branches.error && locations.some(b=>b.id===policyBranch))) && <WorkforcePolicies key={policyBranch} siteId={siteId} actorId={actorId} locationId={policyBranch || null} />}
    </SectionCard>
  </div></SettingsContentLayout>
}

export function AttendanceSettings({ embedded = false }: { embedded?: boolean }) {
  const {t}=useLocalization()
  return <AttendanceGate view="settings" renderDemo={demo => <DemoSettings demo={demo}/>}>{scope=><>
    {!embedded && <h1 className="sr-only">{t('layout.sidebar.attendanceSettings')}</h1>}
    <Settings {...scope}/>
  </>}</AttendanceGate>
}
