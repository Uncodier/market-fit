'use client'

import { emptyFromCount } from '@/lib/navigation/list-state'
import { ResultsSkeleton } from '@/app/hr/people-skeletons'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import useSWR, { useSWRConfig } from 'swr'
import { useLocalization } from '@/app/context/LocalizationContext'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { TopBarListState } from '@/app/components/navigation/topbar-primary-actions'
import { EmployeeRowMenu } from '@/app/hr/row-menu'
import { Button } from '@/app/components/ui/button'
import { SearchInput } from '@/app/components/ui/search-input'
import { LayoutViewSelector } from '@/app/components/view-selector'
import { DepartmentSidebar } from './department-sidebar'
import { EMPLOYEE_PROFILE_CREATED } from '@/app/hr/employee-profile-events'
import { DiagramView, List, Users } from '@/app/components/ui/icons'
import { PeopleToolbar } from '@/app/hr/people-toolbar'
import { EnrollmentQueue } from '@/app/hr/enrollment-queue'
import { RosterImport } from '@/app/hr/roster-import'
import { state } from '@/app/hr/people-contract'
import { NativeSelect } from '@/app/components/ui/native-select'
import { ResponsiveTabsList } from '@/app/components/ui/responsive-tabs-list'
import { Tabs, TabsContent } from '@/app/components/ui/tabs'
import { ReportingChart } from './reporting-chart'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/app/components/ui/table'
import { EmptyState } from '@/app/components/ui/empty-state'
import { Pages, PeopleWorkspace } from '@/app/hr/workspace'
import { readOrgDirectory, readOrgDepartments, readBranches } from '@/app/hr/people-actions'
import type { Scope, DirectoryRow, OrgFilters } from '@/app/hr/people-contract'
import { demoDirectory, type PeopleSource } from '@/app/hr/demo-people'
import { EmployeeEditor } from './employee-editor'

type DirectoryView = 'chart' | 'directory'

function Directory(source:PeopleSource) {
  const { scope, demo } = source
  function profile(id:string,label:string) {
    return <NavigationLink className="font-medium text-foreground underline-offset-4 hover:underline" href={`/employee/${id}`}>{label}</NavigationLink>
  }

  const { t }=useLocalization()
  const opener=useRef<HTMLButtonElement>(null), fallback=useRef<HTMLDivElement>(null)
  const restoreFocus=()=>{if(opener.current?.isConnected) opener.current.focus(); else fallback.current?.focus()}
  const [view,setView]=useState<DirectoryView>('chart'), [offset,go]=useState(0), [query,setQuery]=useState(''), [term,setTerm]=useState(''), [edit,setEdit]=useState('')
  const [status,setStatus]=useState<OrgFilters['status']>('active'), [department,setDepartment]=useState<string|null>(null)
  const pendingLink = useSearchParams().get('tab') === 'pending'
  const [selection, setSelection] = useState({ pendingLink, pending: pendingLink })
  if (selection.pendingLink !== pendingLink) setSelection({ pendingLink, pending: pendingLink })
  const { pending } = selection
  const [filter, setFilter] = useState('pending')
  const { mutate } = useSWRConfig()
  // PeopleWorkspace isolates this cache by actor and site.
  const refresh = useCallback(() => mutate(key => Array.isArray(key) &&
    ['org-directory','org-departments','enrollments'].includes(key[0])), [mutate])
  const filters: OrgFilters = {status,department,search:term}
  const result=useSWR(scope && !pending ? ['org-directory',scope,filters,offset] : null, scope ? ()=>readOrgDirectory(scope,filters,offset) : null)
  const departments=useSWR(scope && !pending ? ['org-departments',scope] : null, scope ? ()=>readOrgDepartments(scope) : null)
  const {mutate:reloadPeople}=result, {mutate:reloadDepartments}=departments
  useEffect(()=>{
    if (!scope) return
    const changed=(event:CustomEvent<Scope>)=>{
      if(event.detail?.actor===scope.actor && event.detail.site===scope.site) void refresh()
    }
    window.addEventListener(EMPLOYEE_PROFILE_CREATED,changed)
    return ()=>window.removeEventListener(EMPLOYEE_PROFILE_CREATED,changed)
  },[scope,refresh])
  useEffect(()=>{
    if (query.trim()===term) return
    const timer=setTimeout(()=>{setTerm(query.trim());go(0);setEdit('')},query.trim()?250:0)
    return ()=>clearTimeout(timer)
  },[query,term])
  const branches=useSWR(scope ? ['branches',scope] : null, scope ? ()=>readBranches(scope) : null)
  const branchRows = demo?.branches ?? branches.data
  const data=demo && !pending ? demoDirectory(demo,filters) : result.error?undefined:result.data, people=data?.employees||[]
  const branch=(id:string|null)=>branchRows?.find(b=>b.id===id)?.name||id||t('workforce.hr.unassigned')
  const manager=(e:DirectoryRow)=>e.manager_id?profile(e.manager_id,data?.managers.find(m=>m.id===e.manager_id)?.display_name||t('workforce.org.managerProfile')):t(e.needs_reassignment?'workforce.org.reassign':'workforce.org.noManager')
  const secondary=(id:string,primary:string|null)=>data?.assignments.filter(a=>a.employee_id===id&&a.location_id!==primary).map(a=>branch(a.location_id)).join(', ')
  const selected=people.find(e=>e.id===edit)
  const emptyKind = term || department ? 'filtered' : offset > 0 ? 'page' : status
  const emptyTitle = t(emptyKind === 'filtered' ? 'workforce.org.empty' : `workforce.org.empty.${emptyKind}.title`)
  const emptyDescription = t(emptyKind === 'filtered' ? 'workforce.org.emptyHint' : `workforce.org.empty.${emptyKind}.description`)
  const tabs=['all','active','pending','terminated'].map(value=>({value,label:t(`workforce.org.status.${value}`)}))
  const activeTab = pending ? 'pending' : status
  const changeView=(value:DirectoryView)=>{setEdit('');setView(value)}
  const changeStatus=(value:string)=>{
    if (value !== 'pending' && value !== 'all' && value !== 'active' && value !== 'terminated') return
    const nextPending = value === 'pending'
    if (pending !== nextPending) {
      const url = new URL(window.location.href)
      if (nextPending) url.searchParams.set('tab','pending')
      else url.searchParams.delete('tab')
      window.history.replaceState(null, '', url)
      setSelection({ pendingLink, pending: nextPending })
      setFilter('pending')
    }
    if (value !== 'pending') { setStatus(value); go(0) }
    setEdit('')
  }
  return <div ref={fallback} tabIndex={-1} className="flex min-w-0 flex-1 flex-col md:flex-row">
    {!pending && <TopBarListState empty={demo ? !demo.employees.length : emptyFromCount(data?.employees.length, status === 'all' && !department && !term && offset === 0)} />}
    {!pending && <DepartmentSidebar selected={department} departments={demo ? [...new Set(demo.employees.map(e=>e.department))].sort() : departments.data ?? []} loading={departments.isLoading} failed={!!departments.error}
      onSelect={name=>{setDepartment(name);go(0);setEdit('')}} />}
    <Tabs value={activeTab} onValueChange={changeStatus} className="flex min-w-0 flex-1 flex-col">
    <PeopleToolbar departments={!pending}
      tabs={<ResponsiveTabsList tabs={tabs} activeTab={activeTab} onTabChange={changeStatus} aria-label={t('workforce.org.statusLabel')} overflowLabel={t('workforce.people.more')}/>}
      actions={scope && branchRows && !branches.error && <RosterImport scope={scope} branches={branchRows} refresh={refresh} />}
      search={!pending && <SearchInput aria-label={t('workforce.org.searchLabel')} placeholder={t('workforce.org.searchHint')} clearLabel={t('attendance.home.clear')}
        className="w-full h-10 md:h-9" containerClassName="w-44 max-w-full sm:w-60" maxLength={160} value={query} onChange={e=>setQuery(e.target.value)} />}
      controls={pending ? <NativeSelect aria-label={t('workforce.hr.state')} value={filter} onChange={e=>setFilter(e.target.value)} className="border-input bg-background focus:ring-ring">
        {state.options.map(value=><option key={value} value={value}>{t(`workforce.hr.state.${value}`)}</option>)}
      </NativeSelect> : <LayoutViewSelector currentView={view} onViewChange={changeView} label={t('workforce.org.views')} options={[
        { value:'chart', label:t('workforce.org.chart'), icon:DiagramView },
        { value:'directory', label:t('workforce.org.directory'), icon:List },
      ]}/>}
    />
    <TabsContent value={activeTab} className="m-0 flex flex-1 flex-col gap-4 px-4 py-5 lg:px-8">
      {branches.error || (!pending && result.error) ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
          <p>{t(pending ? 'workforce.hr.unavailable' : 'workforce.org.unavailable')}</p>
          <Button size="sm" variant="outline" onClick={()=>{void refresh();void branches.mutate()}}>{t('common.retry')}</Button>
        </div>
      ) : !branchRows ? <ResultsSkeleton view={pending ? 'enrollments' : view} label={t('workforce.hr.loading')}/> :
        pending ? <EnrollmentQueue key={filter} {...source} branches={branchRows} filter={filter}/> :
        !data ? <ResultsSkeleton view={view} label={t('workforce.hr.loading')}/> : <>
        {!people.length ? <EmptyState className="flex-1" variant="fancy" icon={<Users />} title={emptyTitle} description={emptyDescription} /> : view==='chart' ?
          <ReportingChart people={people} profile={profile} manager={manager}/> :
          <div className="overflow-hidden rounded-lg border bg-card"><Table aria-label={t('workforce.org.directory')} className="table-auto [&_td]:px-3 [&_td]:py-1.5 [&_th]:h-9 [&_th]:px-3 [&_th]:text-xs">
            <TableHeader className="bg-secondary/40"><TableRow>{['workforce.hr.employee','workforce.org.role','workforce.org.reportsTo','workforce.hr.branch',demo?'workforce.org.statusLabel':'workforce.hr.action'].map(key=><TableHead scope="col" key={key} className={key==='workforce.org.reportsTo'?'hidden sm:table-cell':key==='workforce.hr.branch'?'hidden lg:table-cell':undefined}>{t(key)}</TableHead>)}</TableRow></TableHeader>
            <TableBody>{people.map(e=><TableRow key={e.id} data-state={edit===e.id?'selected':undefined}>
              <TableCell className="[overflow-wrap:anywhere]">{profile(e.id,e.display_name)}<div className="text-xs text-muted-foreground">{e.employee_number}</div><div className="text-xs text-muted-foreground sm:hidden">{manager(e)}</div></TableCell>
              <TableCell className="[overflow-wrap:anywhere]">{e.job_title||'—'}<div className="text-xs text-muted-foreground">{e.department||'—'}</div><div className="text-xs text-muted-foreground lg:hidden">{[branch(e.location_id),secondary(e.id,e.location_id)].filter(Boolean).join(' · ')}</div></TableCell>
              <TableCell className="hidden sm:table-cell">{manager(e)}</TableCell>
              <TableCell className="hidden lg:table-cell">{branch(e.location_id)}<div className="text-xs text-muted-foreground">{secondary(e.id,e.location_id)}</div></TableCell>
              <TableCell className="w-16 text-right">{scope && e.employment_active ? <EmployeeRowMenu name={e.display_name} action={t('workforce.org.manage')}
                onOpen={trigger=>{opener.current=trigger;setEdit(e.id)}}/> : <span className="text-xs text-muted-foreground">{t(e.employment_active?'workforce.org.status.active':'workforce.org.status.terminated')}</span>}</TableCell>
            </TableRow>)}</TableBody>
          </Table></div>}
        {scope && view==='directory' && selected?.employment_active && <EmployeeEditor restoreFocus={restoreFocus} key={selected.id} scope={scope} e={selected} branches={branchRows} close={()=>setEdit('')} refresh={()=>Promise.all([reloadPeople(),reloadDepartments()])}/>}
        <Pages offset={offset} more={data.more} go={n=>{go(n);setEdit('')}}/>
      </>}
    </TabsContent>
  </Tabs></div>
}
export default function OrganizationChartPage() { return <PeopleWorkspace>{source=><Directory {...source}/>}</PeopleWorkspace> }
