'use client'

import { useId, useState } from 'react'
import { useLocalization } from '@/app/context/LocalizationContext'
import { Button } from '@/app/components/ui/button'
import { CustomSelect } from '@/app/components/ui/custom-select'
import { SectionCard, SectionCardContent, SectionCardHeader } from '@/app/components/ui/section-card'
import { QrCode } from '@/app/components/ui/icons'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { LocationKioskTabs } from '@/app/components/settings/location-kiosk-tabs'
import { ShopKioskShareSkeleton } from '@/app/components/settings/ShopKioskShareSkeleton'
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
  return <div className="mx-auto w-full max-w-[880px] space-y-8 px-4 py-8 md:px-16">
    <section aria-labelledby={title} className="min-w-0 space-y-4">
      <div><h2 id={title} className="flex items-center gap-2 text-lg font-semibold text-foreground"><QrCode className="size-5 text-muted-foreground" aria-hidden/>{t(copy+'title')}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t(copy+'hint')}</p></div>
      <div className="space-y-4 rounded-xl border bg-card p-4 text-card-foreground shadow-sm md:p-6">
        {branches.error ? <div className="flex flex-wrap items-center gap-3"><p role="alert" className="text-sm text-muted-foreground">{t('attendance.home.branchesError')}</p>
          <Button size="sm" variant="outline" onClick={()=>void branches.mutate()}>{t('common.retry')}</Button></div>
          : !branches.data ? <ShopKioskShareSkeleton label={t(copy+'loading')} />
          : !selected ? <p className="text-sm text-muted-foreground">{t(copy+'empty')} <NavigationLink className="underline" href="/settings?tab=company">{t('settings.tabs.company')}</NavigationLink></p>
          : <LocationKioskTabs locations={locations} selected={selected.id} onSelect={chooseKiosk} label={t('attendance.home.branch')} labelledBy={title}>
              <BranchSign key={selected.id} siteId={siteId} locationId={selected.id} name={selected.name}/>
            </LocationKioskTabs>}
      </div>
    </section>
    {selected && !branches.error && <LiveDisplay key={selected.id} siteId={siteId} locationId={selected.id} branchName={selected.name} />}
    <SectionCard role="region" aria-label={t('attendance.settings.policy.title')}>
      <SectionCardHeader title={t('attendance.settings.policy.title')} description={t('attendance.settings.policy.description')} />
      <SectionCardContent>
      <label className="grid max-w-sm gap-1.5 text-sm font-medium">{t(copy+'policyScope')}
        <CustomSelect value={policyBranch} onChange={event=>choosePolicyBranch(event.target.value)}>
          <option value="">{t(copy+'siteOrDepartment')}</option>
          {locations.map(location=><option key={location.id} value={location.id}>{location.name}</option>)}
        </CustomSelect>
      </label>
      {(!policyBranch || (!branches.error && locations.some(b=>b.id===policyBranch))) && <WorkforcePolicies key={policyBranch} siteId={siteId} actorId={actorId} locationId={policyBranch || null} />}
      </SectionCardContent>
    </SectionCard>
  </div>
}

export function AttendanceSettings({ embedded = false }: { embedded?: boolean }) {
  const {t}=useLocalization()
  return <AttendanceGate view="settings" renderDemo={demo => <DemoSettings demo={demo}/>}>{scope=><>
    {!embedded && <h1 className="sr-only">{t('layout.sidebar.attendanceSettings')}</h1>}
    <Settings {...scope}/>
  </>}</AttendanceGate>
}
