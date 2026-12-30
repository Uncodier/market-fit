'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useDeferredValue, useRef, useState } from 'react'
import useSWR from 'swr'
import { TopBarPrimaryActions } from '@/app/components/navigation/topbar-primary-actions'
import { ModuleImage } from '@/app/components/navigation/ModuleImage'
import { openDetailFromView } from '@/lib/navigation/detail-view-navigation'
import { Button } from '@/app/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/app/components/ui/dialog'
import { EmptyState } from '@/app/components/ui/empty-state'
import { Briefcase, Calendar, Eye, FileText, Globe, Plus, Settings, Users } from '@/app/components/ui/icons'
import { ToolbarIconButton } from '@/app/components/ui/toolbar-icon-button'
import { Pagination } from '@/app/components/ui/pagination'
import type { PeopleSource } from '../demo-people'
import { RecruitmentAccess } from './access-panel'
import { loadRecruitment, saveRecruitment } from './actions'
import { ApplicationBoard, useApplicationGrouping } from './application-board'
import { Applications, Candidates, Jobs, Offers, openingName } from './collections'
import { canEdit } from './job-actions'
import { recruitmentDemo } from './demo'
import { Editor, openJobs } from './forms'
import { Interviews } from './interviews'
import type { Application, Filters, Save, Workspace } from './model'
import { JobsPreview } from './preview'
import { Review } from './review'
import { hasFilters, Metrics, WorkspaceTools } from './workspace-tools'
import { candidateHref, destinations, employerSettingsHref, pendingReviewHref, sectionsFor, type Section } from './destinations'
import { JobDetail } from './job-detail'
import { MetricsShape, RecruitmentSkeleton } from './skeletons'

type Panel = 'Access' | 'New job' | 'Edit job' | 'New application' | 'Review' | 'Preview'
const emptyFilters = (section: Section): Filters => ({ section, page: 1, search: '' })

function EmptyResults({ section, filtered }: { section: Section; filtered: boolean }) {
  const descriptions = {
    Overview: 'Job applications and talent pool submissions will appear here.',
    Jobs: 'Openings and their staffing progress will appear here.',
    Applications: 'Applications to your openings will appear here as candidates apply.',
    Candidates: 'The latest submission from each candidate will appear here.',
    Interviews: 'Scheduled interviews will appear here when they are assigned.',
    Offers: 'Offer terms and approval requests will appear here.',
    Analytics: '',
  }
  const Icon = section === 'Jobs' ? Briefcase : section === 'Interviews' ? Calendar : section === 'Offers' ? FileText : Users
  const label = section === 'Overview' ? 'submissions' : section.toLowerCase()
  return <EmptyState className="flex-1" variant="fancy" icon={<Icon />}
    title={filtered ? `No matching ${label}` : `No ${label} yet`}
    description={filtered ? 'Try another search or clear your filters to see all results.' : descriptions[section]} />
}

export function RecruitmentWorkspace({ source, application, initialSection='Overview', initialStage, opening, canAccess, reviewVersion }: {
  reviewVersion?:number
  source: PeopleSource; application?: string; initialSection?: Section; initialStage?:Filters['stage']; opening?:string; canAccess?:(key:string)=>boolean
}) {
  const router=useRouter()
  const { scope, demo } = source
  const [filters, setFilters] = useState<Filters>({ ...emptyFilters(!opening && initialSection==='Analytics' ? 'Overview' : initialSection), stage:initialStage, search: application ?? '' })
  const [status,setStatus]=useState('All')
  const [panel, setPanel] = useState<Panel | undefined>(application ? 'Review' : undefined)
  const [selection, setSelection] = useState(application)
  const [board, setBoard] = useState(initialSection==='Applications')
  const [calendar, setCalendar] = useState(false)
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const [failed, setFailed] = useState(false)
  const { section, page } = filters
  const search = useDeferredValue(filters.search)
  const query = { ...filters, opening, search: section === 'Jobs' ? '' : search }
  const result = useSWR(scope ? ['recruitment', scope, query] : null, () => loadRecruitment(scope, query), {
    // Keep the filter inputs mounted during search. Rows and dialogs stay hidden while loading.
    revalidateOnFocus: true, keepPreviousData: true, shouldRetryOnError: false,
  })
  const data: Workspace | undefined = demo ? recruitmentDemo(demo, query) : result.data
  const loading = !demo && result.isLoading
  const grouping=useApplicationGrouping(section==='Applications' && board?data:undefined)

  function open(next?: Panel, id?: string) {
    if (!next && application && filters.search === application) setFilters({ ...filters, search: '' })
    setPanel(next)
    setSelection(id)
    setFailed(false)
  }
  function update(next: Filters) {
    if (pending.current) return
    setFilters(next)
    setFailed(false)
  }
  function navigate(next:Section,stage?:Filters['stage']) {
    if (pending.current) return
    if (!opening) { router.push(destinations[next].href+(stage?`?stage=${stage}`:'')); return }
    update({...emptyFilters(next),stage})
  }
  const save = async (change: Parameters<Save>[0], inline = false) => {
    if (!scope || pending.current || loading) {
      if (inline) throw new Error('Job unavailable')
      return
    }
    pending.current = true
    setBusy(true)
    setFailed(false)
    try {
      const saved=await saveRecruitment(scope, change)
      if (reviewVersion && change.action==='hire' && saved===application && saved===change.id &&
        change.version===reviewVersion && canAccess?.('contracts')) {
        // The hire advances the application exactly once. The destination
        // rechecks that revision and never assigns terms on navigation.
        open()
        router.replace(pendingReviewHref(saved,reviewVersion+1,'contract'))
        return
      }
      await result.mutate()
      open()
      if (change.action === 'job') {
        setStatus('All')
        if (section==='Jobs') setFilters(emptyFilters('Jobs'))
        else router.push(destinations.Jobs.href)
      }
      if (change.action === 'apply') {
        if (opening || section==='Applications') setFilters(emptyFilters('Applications'))
        else router.push(destinations.Applications.href)
      }
    } catch (error) {
      setFailed(true)
      if (inline) throw error
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  if (result.error) return <div className="space-y-3 p-6" role="alert">
    <p>Recruitment unavailable. Check your access and try again.</p>
    <Button variant="outline" onClick={() => void result.mutate()}>Retry</Button>
  </div>
  if (!data) return <RecruitmentSkeleton section={section} opening={!!opening} board={board} calendar={calendar}/>

  // The first scoped read establishes the role. A later change in grants can also remove the active view.
  const allowed = sectionsFor(data.role,canAccess).filter(s=>!opening || s!=='Jobs')
  const selectedJob=opening ? data.jobs.find(j=>j.id===opening) : undefined
  if (!allowed.length || (opening && (!selectedJob || !allowed.includes('Overview')))) {
    return <p role="alert" className="p-6">Job unavailable. <Link className="underline" href="/hr/recruitment">Recruitment</Link></p>
  }
  if (!loading && !allowed.includes(section)) {
    if (initialSection!=='Overview' && !opening) return <div className="space-y-3 p-6">
      <p role="alert">This view is not available for your role.</p>
      <Link className="underline" href={destinations[allowed[0]].href}>Open {allowed[0]}</Link>
    </div>
    setFilters({ ...emptyFilters(allowed[0]), search: panel === 'Review' ? selection ?? '' : '' })
    if (panel !== 'Review') open()
    return null
  }

  const owner = data.role === 'owner'
  const intake = owner || data.role === 'recruiter'
  const row = data.rows.find(item => item.id === selection)
  if (reviewVersion && !loading && panel==='Review' && selection===application &&
      (!owner || !row || row.version!==reviewVersion || row.erased || row.offer?.state!=='Accepted' ||
       row.stage!==initialStage || row.contract || (row.stage==='Hired' ? !row.employee : !!row.employee))) {
    return <p role="alert" className="p-6">This review is no longer current. <Link className="underline" href="/hr/offers">Reopen Offers</Link></p>
  }
  const job = data.jobs.find(item => item.id === selection)
  const analytics = section === 'Analytics'
  const overview = section === 'Overview'
  const jobList = section === 'Jobs'
  const jobs = data.jobs.filter(item => (status==='All'||item.state===status) && `${item.title} ${item.department} ${item.location}`.toLowerCase().includes(search.trim().toLowerCase()))
  if (filters.sort==='oldest') jobs.reverse()
  if (filters.sort==='name_asc' || filters.sort==='name_desc') jobs.sort((a,b)=>(filters.sort==='name_desc'?-1:1)*a.title.localeCompare(b.title))
  const total = jobList ? jobs.length : data.total
  const empty = jobList ? !total : !data.rows.length
  const canSave = !!scope && !busy && !loading
  const filtered = hasFilters(filters) || (jobList && status!=='All')
  const site=scope?.site ?? demo!.siteId
  const profile=(item:Application)=>allowed.includes('Candidates') && !item.erased ? candidateHref(item.candidate,item.id) : undefined
  const select=(item:Application,ordered=data.rows)=>{
    if (busy || loading) return
    const href=profile(item)
    if (!href) return open('Review',item.id)
    router.push(openDetailFromView(site,href,ordered.filter(r=>!r.erased).map(r=>candidateHref(r.candidate))))
  }
  const props = { data, select, profile, linkJobs:allowed.includes('Jobs') }
  const newApplication = scope && intake && allowed.includes('Applications') && openJobs(data).some(j=>j.active) &&
    <Button data-permission="allow" size="sm" variant={opening?'ghost':'default'} className={opening?'h-8':undefined} disabled={!canSave} onClick={()=>open('New application')}>
      <Plus className={opening?'mr-1.5 size-3.5':'mr-1 size-4'}/>New application
    </Button>
  const primary = !opening && (jobList || overview) && owner && scope && allowed.includes('Jobs') ?
    <Button size="sm" disabled={!canSave} onClick={()=>open('New job')}><Plus className="mr-1 size-4"/>New job</Button>
    : !opening && newApplication
  const actions=owner && (overview || jobList) && <>
    <ToolbarIconButton label="Preview Jobs" disabled={loading || busy} onClick={()=>open('Preview')}><Eye className="size-4"/></ToolbarIconButton>
    {scope && data.portal?.published && <ToolbarIconButton label="View public page" onClick={()=>router.push(`/jobs/${data.portal!.slug}`)}><Globe className="size-4"/></ToolbarIconButton>}
    {scope && <>
      <ToolbarIconButton label="Employer profile settings" disabled={!canSave} onClick={()=>router.push(employerSettingsHref)}><Settings className="size-4"/></ToolbarIconButton>
      <ToolbarIconButton label="Access" disabled={!canSave} onClick={()=>open('Access')}><Users className="size-4"/></ToolbarIconButton>
    </>}
  </>
  const message = failed && <p className="text-sm text-destructive" role="alert">
    Unable to verify this change. Refresh and check the current record, dates and conflicts before retrying.
  </p>

  const toolbar=<WorkspaceTools {...{data,filters,update,board,calendar,setBoard,setCalendar,status,setStatus,grouping}}
    actions={opening?undefined:actions} detail={!!opening}/>
  const content=<>
      {!panel && message}
      {!opening && !loading && owner && (overview || jobList) && !data.portal?.published && <p className="rounded-lg border bg-background p-4 text-sm">
        Public Jobs is offline. Publish the employer profile in <Link className="underline" href={employerSettingsHref}>Settings → Human resources</Link> to share open roles.
      </p>}
      {(overview || analytics) && (loading ? <MetricsShape analytics={analytics}/> :
        <Metrics data={data} analytics={analytics} detail={!!opening} sections={allowed} navigate={navigate}/>)}
      {!analytics && <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-medium">{overview ? 'Recent submissions' : section}
          {!loading && <span className="ml-2 text-sm font-normal text-muted-foreground">
            {total}{section === 'Interviews' ? ' applications' : ''}
          </span>}
        </h2>
        {!opening && filtered && <Button size="sm" variant="ghost" disabled={busy} onClick={() => {setStatus('All');update(emptyFilters(section))}}>Clear filters</Button>}
      </div>}
      {loading ? <RecruitmentSkeleton section={section} resultsOnly board={board} calendar={calendar}/> : !analytics && <>
        {empty ? <EmptyResults section={section} filtered={filtered} /> : <fieldset disabled={busy} className="w-full min-w-0" aria-busy={busy}>
          {jobList ? <Jobs data={data} jobs={jobs} site={site} board={board} save={canSave && owner ? save : undefined} edit={id => open('Edit job', id)} />
            : section === 'Candidates' ? <Candidates {...props} />
            : section === 'Offers' ? <Offers {...props} />
            : section === 'Interviews' ? <Interviews {...props} calendar={calendar} />
            : section === 'Applications' && board ? <ApplicationBoard {...props} field={grouping.field} save={canSave ? save : undefined} />
            : <Applications {...props} />}
        </fieldset>}
        {!jobList && page > 1 && empty && <Button variant="outline" onClick={() => update({ ...filters, page: 1 })}>Return to first page</Button>}
        {!jobList && <Pagination currentPage={page} totalPages={Math.max(page, Math.ceil(total / 25))} disabled={busy}
          onPageChange={next => update({ ...filters, page: next })} />}
      </>}
  </>
  return <main className="workspace-collection flex min-w-0 flex-1 flex-col">
    {selectedJob ? <JobDetail key={`${selectedJob.id}:${selectedJob.state}:${data.role}`} scope={scope} job={selectedJob} data={data} section={section} navigate={navigate} sections={allowed}
      tools={!overview && !analytics && toolbar} demo={!!demo} busy={busy || loading} preview={()=>open('Preview')}
      create={newApplication} save={canSave && owner?change=>save(change,change.action==='edit'):undefined} edit={id=>open('Edit job',id)}>{content}</JobDetail> : <>
      {primary && <TopBarPrimaryActions>{primary}</TopBarPrimaryActions>}
      {toolbar}
      <div className="flex min-w-0 flex-1 flex-col gap-4 overflow-y-auto bg-muted/30 p-4 md:p-8">
        {primary && <div className="self-end [body:has([data-page-primary-actions])_&]:hidden">{primary}</div>}
        {overview && <nav aria-label="Recruitment screens" className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
          {allowed.filter(s=>s!=='Overview' && s!=='Analytics').map(s=><Link key={s} href={destinations[s].href}
            className="flex items-center gap-2 rounded-xl border bg-background p-2 text-sm font-medium shadow-sm hover:bg-accent md:gap-3 md:p-3">
            <span aria-hidden="true" className="inline-flex"><ModuleImage area="hr" itemKey={destinations[s].key} title={s} className="size-8 rounded-lg md:size-10 md:rounded-xl"/></span>
            {s}
          </Link>)}
        </nav>}
        {content}
      </div>
    </>}
      {panel && !loading && <Dialog open onOpenChange={value => { if (!value && !busy) open() }}>
        <DialogContent className={`max-h-[90dvh] overflow-auto ${panel === 'Preview' ? 'sm:max-w-4xl' : 'sm:max-w-xl'}`} busy={busy}>
          <DialogHeader>
            <DialogTitle>{panel === 'Review' ? row?.name ?? 'Application unavailable' : panel === 'Preview' ? selectedJob?.title ?? 'Jobs preview' : panel}</DialogTitle>
            <DialogDescription>{panel === 'Review' && row ? openingName(row, data) : panel === 'Preview'
              ? selectedJob ? `${selectedJob.department} · ${selectedJob.location}` : 'Employer page preview · No submissions' : 'Recruitment workspace'}</DialogDescription>
          </DialogHeader>
          {message}
          <fieldset className="min-w-0" disabled={busy}>
            {panel === 'Review' && (row ? <Review key={`${data.role}:${row.id}:${row.version}`} {...{ row, data, scope, save }}
              showProfiles={allowed.includes('Candidates')} canApply={allowed.includes('Applications')}
              refresh={() => { open(); void result.mutate() }} add={() => open('New application', row.id)} />
              : <p>This submission is no longer available to you.</p>)}
            {panel === 'Preview' && (selectedJob ? <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{selectedJob.description}</p> : owner && <JobsPreview data={data}/>)}
            {panel === 'Access' && scope && owner && <RecruitmentAccess {...{ scope, data, save }} />}
            {panel === 'New application' && scope && intake && <Editor mode={panel} scope={scope} save={save} candidate={row}
              data={{ ...data, jobs: data.jobs.filter(item => item.active) }} />}
            {panel === 'Edit job' && scope && owner && (job && canEdit(job)
              ? <Editor mode={panel} {...{ data, scope, save, job }} /> : <p>This job is no longer editable.</p>)}
            {panel === 'New job' && scope && owner && <Editor mode={panel} {...{ data, scope, save }} />}
          </fieldset>
        </DialogContent>
      </Dialog>}
  </main>
}