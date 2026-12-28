'use client'

import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { ModuleImage } from '@/app/components/navigation/ModuleImage'
import { useOptionalPermissions } from '@/app/context/PermissionContext'
import { useScreenAccess } from '@/app/context/ScreenAccessContext'
import { useLocalization } from '@/app/context/LocalizationContext'
import { Button } from '@/app/components/ui/button'
import { ResponsiveTabsList } from '@/app/components/ui/responsive-tabs-list'
import { StickyHeader } from '@/app/components/ui/sticky-header'
import { Tabs, TabsContent } from '@/app/components/ui/tabs'
import { demoDirectory, type PeopleSource } from '@/app/hr/demo-people'
import { DossierPanel } from '@/app/hr/dossier/private-dossier'
import { uuid } from '@/app/hr/people-contract'
import { DossierSkeleton } from '@/app/hr/people-skeletons'
import { PeopleWorkspace } from '@/app/hr/workspace'
import { HiringSource } from '@/app/hr/recruitment/source-link'
import { EmployeeDetails } from './employee-details'
import { DemoDocuments } from './demo-documents'
import { AttendanceHistory, type AttendanceRows } from './attendance-history'
import { PayrollContract } from './payroll-contract'
import { readEmployeeProfile } from './actions'

export function EmployeeWorkspace({ employee }: { employee: string }) {
  return <PeopleWorkspace chart>{source => <Profile source={source} employee={employee} />}</PeopleWorkspace>
}

function Profile({ source, employee }: { source: PeopleSource; employee: string }) {
  const { t } = useLocalization()
  const access = useScreenAccess()
  const permissions = useOptionalPermissions()
  const { scope, demo } = source
  const valid = uuid.safeParse(employee).success
  const { data, error, mutate } = useSWR(scope && valid ? ['employee-profile', scope, employee] : null,
    () => readEmployeeProfile(scope, employee))
  const [tab, setTab] = useState('profile')
  const [attendanceOffset, setAttendanceOffset] = useState(0)
  const [demoAttendance, setDemoAttendance] = useState<AttendanceRows>([])
  const directory = demo && demoDirectory(demo, { status: 'all', department: null, search: '' })
  const fixture = directory && directory.employees.find(row => row.id === employee)
  const profile = demo ? fixture && {
    ...fixture,
    manager_name: directory && directory.managers.find(row => row.id === fixture.manager_id)?.display_name || null,
    branch_name: demo.branches.find(row => row.id === fixture.location_id)?.name ?? null,
  } : error ? null : data

  const name = profile?.display_name
  useEffect(() => {
    if (!name) return
    const previous = document.title
    const path = `/employee/${employee}`
    document.title = `${name} | ${t('layout.sidebar.organizationChart')}`
    const update = (title: string) => window.dispatchEvent(new CustomEvent('breadcrumb:update', { detail: { title, path } }))
    update(name)
    return () => { document.title = previous; update(t('workforce.employee.title')) }
  }, [employee, name, t])

  const canReadPayroll = !!scope && permissions?.siteId === scope.site && permissions.capabilities?.role === 'owner' && access.canAccessNavKey('payroll')
  const tabs = ['profile','contract','documents'].map(value => ({ value, label: t(`workforce.employee.${value}`) }))
  return <Tabs value={tab} onValueChange={setTab} className="min-w-0">
    {profile && <StickyHeader className="border-b-0">
      <div className="flex w-full min-w-0 items-center py-3">
        <ResponsiveTabsList tabs={tabs} activeTab={tab} onTabChange={setTab} className="w-auto" containerClassName="flex-1"
          aria-label={t('workforce.employee.title')} overflowLabel={t('workforce.people.more')} />
      </div>
    </StickyHeader>}
    <div className="px-4 py-5 lg:px-8">
      {!profile ? (!demo && valid && data === undefined && !error ? <DossierSkeleton label={t('workforce.employee.loading')} /> :
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
          <p>{t('workforce.employee.unavailable')}</p>
          {error && <Button variant="outline" size="sm" onClick={() => void mutate()}>{t('common.retry')}</Button>}
        </div>) : <>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <ModuleImage area="operations" itemKey="employee" title={t('workforce.employee.title')}
              className="size-11 rounded-xl" loading="eager" />
            <div className="min-w-0">
              <h1 className="break-words text-xl font-semibold leading-tight">{profile.display_name}</h1>
              <p className="mt-0.5 text-sm text-muted-foreground">{[profile.job_title, profile.department].filter(Boolean).join(' · ')}</p>
              {profile.employee_number && <p className="mt-1 text-xs text-muted-foreground">{profile.employee_number}</p>}
              {(demo || (canReadPayroll && access.canAccessNavKey('recruitment'))) && <HiringSource source={source} employee={employee}/>}
            </div>
          </div>
        </div>
        <div className="mt-5 flex flex-col border-t border-border/50 lg:flex-row">
          <div className="w-full min-w-0 pt-5 lg:flex-1 lg:pr-8">
          <TabsContent value="profile" className="mt-0">
            <AttendanceHistory source={source} employee={profile} offset={attendanceOffset} onPageChange={setAttendanceOffset}
              canAdd={profile.employment_active && access.isReady && access.canAccessNavKey('attendance')}
              demoRows={demoAttendance} setDemoRows={setDemoAttendance} />
          </TabsContent>
          <TabsContent value="contract" className="mt-0"><PayrollContract source={source} employee={employee} canRead={canReadPayroll} /></TabsContent>
          <TabsContent value="documents" forceMount={demo ? true : undefined} hidden={tab !== 'documents'} className="mt-0">
            {scope ? <DossierPanel key={`${scope.site}:${scope.actor}:${employee}`} scope={{ ...scope, employee }} documentsFirst /> :
              demo && <DemoDocuments key={`${demo.siteId}:${employee}`} active={tab === 'documents'} />}
          </TabsContent>
          </div>
          <aside aria-label={t('workforce.employee.details')} className="mt-5 w-full shrink-0 border-t border-border/50 pt-5 lg:mt-0 lg:w-[340px] lg:border-l lg:border-t-0 lg:pl-8 xl:w-[380px]">
            <div className="lg:sticky lg:top-[calc(var(--topbar-height)+var(--workspace-header-height)+16px)] lg:max-h-[calc(100vh-var(--topbar-height)-var(--workspace-header-height)-25px)] lg:overflow-y-auto">
              <EmployeeDetails key={employee} profile={profile} scope={scope} refresh={() => mutate()} />
            </div>
          </aside>
        </div>
      </>}
    </div>
  </Tabs>
}