'use client'

import { useState, type ComponentType } from 'react'
import { useSWRConfig } from 'swr'
import { useAttendanceBranches } from './use-attendance-branches'
import { useLocalization } from '@/app/context/LocalizationContext'
import { useAttendanceAccess } from './use-attendance-access'
import { Button } from '@/app/components/ui/button'
import { TopBarPrimaryActions } from '@/app/components/navigation/topbar-primary-actions'
import { AttendanceSettingsSkeleton, AttendanceCollectionSkeleton } from './attendance-skeletons'
import { AttendanceToolbar } from './attendance-toolbar'
import { ManualAttendanceDialog, type DemoManualAttendance } from './manual-attendance-dialog'
import { punchKey } from './punch-key'
import { Tabs, TabsContent } from '@/app/components/ui/tabs'
import { SettingsContentLayout } from '@/app/settings/settings-content-layout'
import { DemoCollection, type DemoPunch } from '../demo/collections'
import type { AttendanceDemo } from '../demo/fixture'

export type AttendanceView = 'records' | 'shifts' | 'corrections' | 'settings'
export type AttendanceScope = { siteId:string; actorId:string; location:string; day:string; query:string }
type WorkspaceProps = { view:AttendanceView; Content:ComponentType<AttendanceScope>; onViewChange?:(value:string)=>void }

function Operations({ siteId, actorId, view, Content, onViewChange }: WorkspaceProps & { siteId:string; actorId:string }) {
  const { mutate } = useSWRConfig()
  const branches = useAttendanceBranches(actorId, siteId)
  return <CollectionLayout {...{view,onViewChange}} branches={branches.data ?? []} pending={!branches.data && !branches.error}
    manualScope={view === 'records' || view === 'shifts' ? { siteId, actorId, invalidate: () => {
      void mutate(key => Array.isArray(key) && key[1] === actorId && key[2] === siteId &&
        (key[0] === 'attendance-day-with-names' || key[0] === 'attendance-open-shifts'), undefined, { revalidate: true })
    } } : undefined}
    retryBranches={branches.error ? () => void branches.mutate() : undefined} refresh={(location, day) => void mutate(punchKey(actorId, siteId, location, day))}>
    {filters => <Content key={filters.location} {...{siteId,actorId}} {...filters} />}
  </CollectionLayout>
}

function CollectionLayout({ view, onViewChange, branches, pending = false, retryBranches, refresh, initialDay, manualScope, children }: Pick<WorkspaceProps,'view'|'onViewChange'> & {
  branches: { id:string; name:string }[]; pending?:boolean; retryBranches?:()=>void; refresh?:(location:string,day:string)=>void; initialDay?:string;
  manualScope?: { siteId: string; actorId: string; invalidate?: () => void; demo?: DemoManualAttendance };
  children:(filters:Pick<AttendanceScope,'location'|'day'|'query'>)=>React.ReactNode
}) {
  const { t } = useLocalization()
  const [location, setLocation] = useState('')
  const [query, setQuery] = useState('')
  const [day, setDay] = useState(() => initialDay ?? new Date().toISOString().slice(0, 10))
  const [saved, setSaved] = useState(false)
  const manualAction = manualScope && <ManualAttendanceDialog siteId={manualScope.siteId} actorId={manualScope.actorId} demo={manualScope.demo}
    branches={branches} branch={location} day={day} onSaved={(nextDay, nextBranch) => {
      manualScope.invalidate?.()
      setDay(nextDay)
      setLocation(nextBranch)
      setQuery('')
      setSaved(true)
      onViewChange?.('records')
    }} />
  const panel = children({location,day,query})
  const workspace = <main className="workspace-collection relative flex min-w-0 flex-col bg-card">
    {manualAction && <TopBarPrimaryActions>{manualAction}</TopBarPrimaryActions>}
    <AttendanceToolbar view={view} onViewChange={onViewChange} branches={branches} branchPending={pending} branchFailed={!!retryBranches} branch={location} onBranch={setLocation}
      day={day} onDay={setDay} query={query} onQuery={setQuery} refresh={refresh && (() => refresh(location, day))} />
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-6 overflow-y-auto p-4 md:p-8">
      {retryBranches && <p role="alert" className="text-sm">{t('attendance.home.branchesError')} <Button size="sm" variant="outline" onClick={retryBranches}>{t('common.retry')}</Button></p>}
      {saved && <p role="status" className="text-sm text-muted-foreground">{t('attendance.home.manualSaved')}</p>}
      {onViewChange ? <TabsContent value={view} className="m-0 flex flex-1 flex-col">{panel}</TabsContent> : panel}
    </div>
  </main>
  return onViewChange ? <Tabs className="h-full" value={view} onValueChange={onViewChange}>{workspace}</Tabs> : workspace
}

function DemoOperations({ demo, view, onViewChange }: Pick<WorkspaceProps, 'view' | 'onViewChange'> & { demo: AttendanceDemo }) {
  const [manual, setManual] = useState<DemoPunch[]>([])
  const { workforce } = demo
  const interactive = view === 'records' || view === 'shifts'
  const punches = [...manual, ...demo.punches].sort((a, b) => Date.parse(b.instant) - Date.parse(a.instant))
  const manualScope = interactive ? { siteId: '', actorId: '', demo: {
    employees: workforce.employees.filter(e => e.active).map(e => ({ id: e.id, display_name: e.name, employee_number: e.number })),
    record: ({ employeeId, locationId, recordedAt, action }) => {
      const employee = workforce.employees.find(e => e.id === employeeId && e.active)
      const branch = workforce.branches.find(b => b.id === locationId)
      if (!employee || !branch ||
        punches.some(p => p.employee.id === employeeId && Date.parse(p.instant) === Date.parse(recordedAt))) return false
      setManual(current => [...current, { id: `manual:${employeeId}:${recordedAt}`, manual: true,
        employee: { ...employee, branchId: branch.id }, day: recordedAt.slice(0, 10), instant: recordedAt, action }])
      return true
    },
  } } satisfies { siteId: string; actorId: string; demo: DemoManualAttendance } : undefined
  return <CollectionLayout {...{view, onViewChange, manualScope}} initialDay={workforce.today} branches={workforce.branches}>
    {filters => <DemoCollection {...filters} demo={demo} view={view} punches={punches} />}
  </CollectionLayout>
}

export function AttendanceWorkspace({ view, Content, onViewChange }: WorkspaceProps) {
  return <AttendanceGate view={view} renderDemo={demo => <DemoOperations {...{demo, view, onViewChange}} />}>
    {scope=><Operations view={view} Content={Content} onViewChange={onViewChange} {...scope} />}
  </AttendanceGate>
}

export function AttendanceGate({ view, children, renderDemo }: { view:AttendanceView; children:(scope:{siteId:string;actorId:string})=>React.ReactNode; renderDemo:(demo:AttendanceDemo)=>React.ReactNode }) {
  const isSettings = view === 'settings'
  const access = useAttendanceAccess(isSettings)
  const { t } = useLocalization()
  return <div className={isSettings ? 'relative h-full min-w-0 bg-background text-foreground' : 'relative h-full min-w-0 bg-card'}>
    {!isSettings && <h1 className="sr-only">{t(`attendance.home.${view}`)}</h1>}
    {access.state === 'error' ? <p role="alert" className="p-4 text-sm">{t('attendance.home.accessError')} <Button variant="outline" size="sm" onClick={access.retry}>{t('common.retry')}</Button></p> : access.state === 'loading' ? (isSettings ? <SettingsContentLayout><AttendanceSettingsSkeleton label={t('attendance.home.checking')} /></SettingsContentLayout> : <AttendanceCollectionSkeleton label={t('attendance.home.checking')} view={view} />) :
      access.state === 'denied' ?
        <p className="p-4 text-sm md:p-8">{t('attendance.home.access')}</p> :
        access.state === 'demo' ? <div key={access.siteId} className="h-full min-w-0">{renderDemo(access.demo)}</div> :
        <div key={`${access.actorId}:${access.siteId}`} className="h-full min-w-0">{children({siteId:access.siteId,actorId:access.actorId})}</div>}
  </div>
}
