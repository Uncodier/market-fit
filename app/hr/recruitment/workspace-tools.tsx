'use client'

import Link from 'next/link'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from '@/app/components/ui/button'
import { Calendar, TableRows, X } from '@/app/components/ui/icons'
import { ToolbarIconButton } from '@/app/components/ui/toolbar-icon-button'
import { FilterContainer, FilterSection, MobileFiltersDrawer } from '@/app/components/ui/mobile-filters-drawer'
import { NativeSelect } from '@/app/components/ui/native-select'
import { Popover, PopoverContent, PopoverTrigger } from '@/app/components/ui/popover'
import { ToolbarFilterButton } from '@/app/components/ui/toolbar-filter-button'
import { SortDropdown } from '@/app/components/ui/sort-dropdown'
import { GroupingSelector } from '@/app/components/ui/grouping-selector'
import type { useApplicationGrouping } from './application-board'
import { Progress } from '@/app/components/ui/progress'
import { ResponsiveTabsList } from '@/app/components/ui/responsive-tabs-list'
import { SearchInput } from '@/app/components/ui/search-input'
import { StickyHeader } from '@/app/components/ui/sticky-header'
import { Tabs } from '@/app/components/ui/tabs'
import { LayoutViewSelector, ViewSelector } from '@/app/components/view-selector'
import { stages, type Filters, type Workspace } from './model'
import { destinations, type Section } from './destinations'

export function hasFilters(filters: Filters) {
  return !!(filters.search || filters.stage || filters.job)
}

// The sidebar changes the available width independently of the viewport.
// Reserve room for the active tab and status even with search and sort expanded.
function useCompactJobTools(detail:boolean) {
  const ref=useRef<HTMLDivElement>(null)
  const [compact,setCompact]=useState(false)
  useLayoutEffect(()=>{
    const header=ref.current?.parentElement
    if (!detail || !header || typeof ResizeObserver==='undefined') return
    const measure=()=>setCompact(header.clientWidth>0 && header.clientWidth<1100)
    const observer=new ResizeObserver(measure)
    observer.observe(header)
    measure()
    return ()=>observer.disconnect()
  },[detail])
  return {ref,compact}
}

export function WorkspaceTools({ data, filters, update, board, calendar, setBoard, setCalendar,
  actions, status, setStatus, detail, grouping }: {
  data: Workspace; filters: Filters; update: (filters: Filters) => void
  board: boolean; calendar: boolean; setBoard: (value: boolean) => void; setCalendar: (value: boolean) => void
  actions?:ReactNode; detail:boolean
  status:string; setStatus:(value:string)=>void
  grouping:ReturnType<typeof useApplicationGrouping>
}) {
  const { section } = filters
  const {ref,compact}=useCompactJobTools(detail)
  const jobs = section === 'Jobs'
  const talent = !detail && data.role==='owner' && (section==='Overview'||section==='Candidates')
  const options = talent ? [...stages,'Talent'] as const : stages
  const change = (values:Partial<Filters>)=>update({...filters,...values,page:1})
  const selector = section === 'Applications' || jobs
    ? <ViewSelector currentView={board?'kanban':'table'} onViewChange={view=>setBoard(view==='kanban')} labels={{kanban:'Board view'}}/>
    : section === 'Interviews' && <LayoutViewSelector currentView={calendar ? 'calendar' : 'table'}
        onViewChange={view => setCalendar(view === 'calendar')}
        options={[{ value: 'calendar', label: 'Calendar view', icon: Calendar }, { value: 'table', label: 'Table view', icon: TableRows }]} />
  const titles = jobs ? ['All','Open','Internal','Draft','Paused','Filled','Closed'] : ['All',...options]
  const active = jobs ? status : filters.stage || 'All'
  const choose=(value:string)=>{
    if (jobs) setStatus(value)
    else change({stage:options.find(s=>s===value)??'',job:value==='Talent'?'':filters.job})
  }
  const links=!detail && section!=='Overview' && <Tabs value={active} onValueChange={choose} className="min-w-0 flex-1">
    <ResponsiveTabsList tabs={titles.map(value=>({label:value,value}))} activeTab={active}
      onTabChange={choose} aria-label={jobs?'Job status':'Application stage'}/>
  </Tabs>
  const placeholder = jobs?'Search jobs...':`Search ${section==='Overview'?'submissions':section.toLowerCase()}...`
  const search=(mobile:boolean)=><SearchInput aria-label={placeholder} placeholder={placeholder} value={filters.search} maxLength={100}
    clearLabel={detail && !mobile && !filters.stage?'Clear filters':'Clear search'}
    alwaysExpanded={mobile} containerClassName={mobile?'w-full':detail?'w-44':undefined} onChange={event=>change({search:event.target.value})}/>
  const filterFields=<div className="grid gap-3">
    {!detail && <NativeSelect label="Opening" value={filters.job??''} aria-label="Filter by opening"
      onChange={e=>change({job:e.target.value,stage:filters.stage==='Talent'?'':filters.stage})}>
      <option value="">All openings</option>
      {data.jobs.map(job=><option key={job.id} value={job.id}>{job.title} · {job.location}</option>)}
    </NativeSelect>}
    <NativeSelect label="Stage" aria-label="Filter by stage" value={filters.stage??''} onChange={e=>{
      const stage=options.find(s=>s===e.target.value)??''
      change({stage,job:stage==='Talent'?'':filters.job})
    }}>
      <option value="">All stages</option>{options.map(s=><option key={s}>{s}</option>)}
    </NativeSelect>
    {hasFilters(filters) && <Button variant="outline" onClick={()=>update({section,page:1,search:'',sort:filters.sort})}>Clear filters</Button>}
  </div>
  const controls=<>
    {section!=='Interviews' && <SortDropdown<NonNullable<Filters['sort']>> sortBy={filters.sort??'newest'} setSortBy={sort=>change({sort})}
      options={[{value:'newest',label:'Newest'},{value:'oldest',label:'Oldest'},
        {value:'name_asc',label:'Name A–Z'},{value:'name_desc',label:'Name Z–A'}]}/>}
    {grouping.suggestions.length>0 && <GroupingSelector {...grouping} defaults={[{value:'stage',label:'Stage'}]} label="Group by"/>}
    {selector}
  </>
  const toolbar=<MobileFiltersDrawer tabs={links} actions={actions} controls={controls} triggerText="Search and filters" mobileActions={null} alwaysModal={compact}
    mobileControls={detail?null:controls}>
      <FilterContainer>
        {detail && !compact && filters.stage && <FilterSection desktopOnly><ToolbarIconButton label="Clear filters" onClick={()=>change({search:'',stage:'',job:''})}><X className="size-4"/></ToolbarIconButton></FilterSection>}
        <FilterSection zone="search" mobileOnly={!compact}>{search(true)}</FilterSection>
        {detail && <FilterSection mobileOnly={!compact}><div className="flex flex-wrap items-center gap-2">{controls}</div></FilterSection>}
        {!compact && <FilterSection zone="search" desktopOnly>{search(false)}</FilterSection>}
        {!jobs && <FilterSection mobileOnly={!compact}>{filterFields}</FilterSection>}
        {!jobs && !compact && <FilterSection desktopOnly>
          <Popover><PopoverTrigger asChild><ToolbarFilterButton label="Filters" count={Number(!!filters.job)+Number(!!filters.stage)}/></PopoverTrigger>
            <PopoverContent align="end" aria-label="Filters">{filterFields}</PopoverContent>
          </Popover>
        </FilterSection>}
        {actions && <FilterSection mobileOnly><div className="flex gap-2">{actions}</div></FilterSection>}
      </FilterContainer>
    </MobileFiltersDrawer>
  return detail ? <div ref={ref} role="group" aria-label="Job list tools" className="flex min-w-0 shrink-0 items-center">{toolbar}</div> : <StickyHeader className="py-2">{toolbar}</StickyHeader>
}

export function Metrics({ data, analytics, detail=false, sections, navigate }: {
  data:Workspace; analytics:boolean; detail?:boolean; sections:Section[]; navigate:(section:Section,stage?:Filters['stage'])=>void
}) {
  const { applications, hires, avgDays, accepted, sent, feedback, scheduled } = data.metrics
  const tiles: [string, string | number, Section, Filters['stage']?][] = [
    ['Applications', applications,'Applications'], ['Upcoming interviews', scheduled,'Interviews'],
    ['Feedback due', feedback,'Interviews','Interview'], ['Hires', hires,'Applications','Hired'],
  ]
  if (analytics) {
    tiles.push(['Average days to hire', avgDays ?? '—','Applications','Hired'])
    if (data.role === 'owner') tiles.push(['Offers sent', sent,'Offers'], ['Offers accepted', accepted,'Offers'],
      ['Acceptance rate', sent > 0 ? `${Math.round(accepted / sent * 100)}%` : '—','Offers'])
  }
  function target(label:string,section:Section,stage?:Filters['stage']) {
    if (!sections.includes(section)) return label
    const className='text-left after:absolute after:inset-0 after:z-10 after:rounded-xl hover:underline'
    return detail ? <button type="button" className={className} onClick={()=>navigate(section,stage)}>{label}</button> :
      <Link className={className} href={destinations[section].href+(stage?`?stage=${stage}`:'')}>{label}</Link>
  }
  return <section aria-label={detail?'Job totals':'Workspace totals'} className="space-y-3">
    {!detail && <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <p className="text-muted-foreground">Across all openings you can access · Not affected by filters</p>
      {sections.includes('Analytics') && <Link className="font-medium hover:underline" href={destinations.Analytics.href}>View recruitment report</Link>}
    </div>}
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map(([label, value,section,stage]) => <div key={label} className="relative rounded-xl border bg-background p-4 shadow-sm">
        <dt className="text-sm text-muted-foreground">{target(label,section,stage)}</dt>
        <dd className="mt-1 text-2xl font-semibold tabular-nums">{value}</dd>
      </div>)}
    </dl>
    {analytics && <section className="space-y-4 rounded-xl border bg-background p-5">
      <h2 className="font-semibold">Applications by current stage</h2>
      {stages.map(stage => {
        const count = data.counts[stage] ?? 0
        return <div key={stage} className="relative grid grid-cols-[6rem_1fr_4rem] items-center gap-3 text-sm">
          <span>{target(stage,'Applications',stage)}</span><Progress className="h-2" aria-label={stage} value={applications ? 100 * count / applications : 0} />
          <strong className="text-right tabular-nums">{count}</strong>
        </div>
      })}
    </section>}
  </section>
}