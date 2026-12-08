'use client'

import { useLocalization } from '@/app/context/LocalizationContext'

import { useState } from 'react'
import { useSWRConfig } from 'swr'
import { Input } from '@/app/components/ui/input'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { ArrowLeft } from '@/app/components/ui/icons'
import { StickyHeader } from '@/app/components/ui/sticky-header'
import { ListToolbar } from '@/app/components/ui/list-toolbar'
import { useAttendanceAccess } from '../components/use-attendance-access'
import { Button } from '@/app/components/ui/button'
import { TimesheetsSkeleton } from '../components/attendance-skeletons'
import { OrdinaryWeek } from './ordinary-week'
import { PendingAdjustments } from './pending-adjustments'
import { Export } from './export'
import { Review } from './review'
import { Picker } from './picker'
import { DemoTimesheets } from '../demo/timesheets'
import { useTimesheetCopy, TimesheetSection } from './presentation'

function Workspace({ siteId, actorId }: { siteId: string; actorId: string }) {
  const { text } = useTimesheetCopy()
  const { mutate } = useSWRConfig()
  const [employeeId, setEmployee] = useState('')
  const [locationId, setBranch] = useState('')
  const [day, setDay] = useState('')
  const onQueued = () => { void mutate(['late-time', actorId, siteId, null]) }

  return <div className="grid min-w-0 gap-4 p-4 lg:px-8">
    <TimesheetSection id="daily-review" title={text('daily')} description={text('choose')}>
      <div className="grid min-w-0 gap-3 sm:grid-cols-3">
        <Picker {...{ siteId, actorId }} kind="Employee" value={employeeId} change={setEmployee}/>
        <Picker {...{ siteId, actorId }} kind="Branch" value={locationId} change={setBranch}/>
        <label>{text('day')}<Input type="date" value={day} onChange={e => setDay(e.target.value)}/></label>
      </div>
      {employeeId && locationId && day && <Review key={`${employeeId}:${locationId}:${day}`}
        {...{ siteId, actorId, employeeId, locationId, day, onQueued }}/>}
    </TimesheetSection>
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <OrdinaryWeek siteId={siteId} onQueued={onQueued}/>
      <Export siteId={siteId}/>
    </div>
    <PendingAdjustments siteId={siteId} actorId={actorId}/>
  </div>
}

export default function TimesheetsPage() {
  const { text } = useTimesheetCopy()
  const { t } = useLocalization()
  const access = useAttendanceAccess()
  return <main className="min-w-0">
    <StickyHeader className="bg-card backdrop-blur-none supports-[backdrop-filter]:bg-card">
      <ListToolbar tabs={<NavigationLink href="/attendance" className="inline-flex items-center gap-2 rounded-md px-2 py-2 text-sm font-medium hover:bg-muted">
        <ArrowLeft aria-hidden={true} size={16}/>{text('attendance')}</NavigationLink>}
        controls={access.state === 'ready' && <a className="rounded-md px-2 py-2 text-sm hover:bg-muted" href="#export">{text('jumpExport')}</a>}/>
    </StickyHeader>
    {access.state === 'error' ? <p role="alert" className="p-4 text-sm">{t('attendance.home.accessError')} <Button variant="outline" size="sm" onClick={access.retry}>{t('common.retry')}</Button></p> : access.state === 'loading' ? <TimesheetsSkeleton label={text('checking')} /> : access.state === 'denied' ? <p className="p-4 text-sm text-muted-foreground">{text('denied')}</p>
      : access.state === 'demo' ? <DemoTimesheets key={access.siteId} demo={access.demo}/> : <Workspace key={`${access.actorId}:${access.siteId}`} siteId={access.siteId} actorId={access.actorId}/>}
  </main>
}
