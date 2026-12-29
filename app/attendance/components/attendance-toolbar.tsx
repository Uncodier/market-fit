'use client'

import { StickyHeader } from '@/app/components/ui/sticky-header'
import { ResponsiveTabsList } from '@/app/components/ui/responsive-tabs-list'
import { useScreenAccess } from '@/app/context/ScreenAccessContext'
import type { AttendanceView } from './attendance-workspace'
import { FilterContainer, FilterSection, MobileFiltersDrawer } from '@/app/components/ui/mobile-filters-drawer'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/app/components/ui/dropdown-menu'
import { Select, SelectContent, SelectIconTrigger, SelectItem, SelectTrigger, SelectValue } from '@/app/components/ui/select'
import { CalendarIcon, ExternalLink, MapPin, RotateCw } from '@/app/components/ui/icons'
import { DatePicker } from '@/app/components/ui/date-picker'
import { format, parseISO } from 'date-fns'
import { Skeleton } from '@/app/components/ui/skeleton'
import { SearchInput } from '@/app/components/ui/search-input'
import { ToolbarIconButton } from '@/app/components/ui/toolbar-icon-button'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'
import { useLocalization } from '@/app/context/LocalizationContext'
import { useIsMobile } from '@/app/hooks/use-mobile-view'

const links = [
  ['/attendance/timesheets', 'timesheets', 'attendance'],
  ['/attendance', 'records', 'attendance'], ['/attendance/settings', 'settings', 'attendanceSettings'],
  ['/organization-chart', 'directory', 'organizationChart'], ['/settings?tab=hr', 'hr', 'humanResources'], ['/payroll', 'payroll', 'payroll'],
] as const

export function AttendanceToolbar({ view, onViewChange, branches, branchPending, branchFailed, branch, onBranch, day, onDay, query, onQuery, refresh }: {
  view: AttendanceView; onViewChange?: (value:string)=>void; branches: { id: string; name: string }[]
  branchPending: boolean; branchFailed: boolean; branch: string; onBranch: (id: string) => void; day: string; onDay: (day: string) => void
  query: string; onQuery: (value: string) => void; refresh?: () => void
}) {
  const { t, locale } = useLocalization()
  const mobile = useIsMobile()
  const access = useScreenAccess()
  const selectedDay = day ? parseISO(day) : undefined
  const dateLabel = selectedDay?.toLocaleDateString(locale, { dateStyle: 'medium' })
  const branchLabel = branches.find(item=>item.id===branch)?.name ?? t('attendance.home.allBranches')
  const actions = <DropdownMenu><DropdownMenuTrigger asChild>
    <ToolbarIconButton variant="secondary" label={t('attendance.home.related')}><ExternalLink className="size-4" /></ToolbarIconButton>
  </DropdownMenuTrigger><DropdownMenuContent align="end">{links.filter(([,key,navKey]) => key !== view && (key !== 'records' || view === 'settings') && access.canAccessNavKey(navKey)).map(([href, key]) => <DropdownMenuItem key={href} asChild>
    <NavigationLink href={href}>{t(`attendance.home.${key}`)}</NavigationLink>
  </DropdownMenuItem>)}</DropdownMenuContent></DropdownMenu>
  return <StickyHeader className="bg-card backdrop-blur-none supports-[backdrop-filter]:bg-card">
    <div className="flex w-full min-w-0 items-center justify-end gap-2 py-3 md:gap-3">
      {onViewChange && <div className="min-w-0 flex-1"><ResponsiveTabsList
        tabs={['records','shifts','corrections'].map(value => ({value, label:t(`attendance.home.${value}`)}))}
        activeTab={view} onTabChange={onViewChange} aria-label={t('attendance.home.title')} overflowLabel={t('attendance.home.more')} /></div>}
      <div className="min-w-0 max-w-full shrink-0">
        <MobileFiltersDrawer triggerText={t('attendance.home.filters')} controls={actions} mobileActionsBeforeDrawer>
          <FilterContainer>
            {view === 'records' && <FilterSection zone="search" title={t('attendance.home.search')}>
              <SearchInput value={query} placeholder={t('attendance.home.search')} aria-label={t('attendance.home.search')}
                clearLabel={t('attendance.home.clear')} alwaysExpanded={mobile} onChange={event => onQuery(event.target.value)}
                containerClassName={mobile ? 'w-full' : 'w-44 max-w-full'} className="h-10 md:h-9" />
            </FilterSection>}
            <FilterSection title={t('attendance.home.branch')}>{branchPending ? <div role="status" aria-label={t('attendance.settings.kiosk.loading')} aria-busy="true"><Skeleton aria-hidden="true" className="h-9 w-9 motion-reduce:animate-none"/></div> : <Select disabled={branchFailed} value={branch || 'all'} onValueChange={value => onBranch(value === 'all' ? '' : value)}>
              {mobile ? <SelectTrigger aria-label={t('attendance.home.branch')}><SelectValue /></SelectTrigger> :
                <SelectIconTrigger label={t('attendance.home.branch')} tooltipLabel={`${t('attendance.home.branch')}: ${branchLabel}`}><MapPin className={branch ? 'size-4 text-primary' : 'size-4'} /></SelectIconTrigger>}
              <SelectContent><SelectItem value="all">{t('attendance.home.allBranches')}</SelectItem>
                {branches.map(b => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
              </SelectContent>
            </Select>}</FilterSection>
            {view === 'records' && <FilterSection title={t('attendance.home.day')}><DatePicker date={selectedDay} showEvents={false} setDate={value=>onDay(format(value,'yyyy-MM-dd'))}
              trigger={mobile ? undefined : <ToolbarIconButton variant="secondary" label={t('attendance.home.day')} tooltipLabel={`${t('attendance.home.day')}: ${dateLabel}`}><CalendarIcon className="size-4" /></ToolbarIconButton>} /></FilterSection>}
            {view === 'records' && refresh && <FilterSection title={t('attendance.home.refresh')}><ToolbarIconButton variant="secondary" label={t('attendance.home.refresh')} disabled={!day} onClick={refresh}>
              <RotateCw className="size-4" />
            </ToolbarIconButton></FilterSection>}
          </FilterContainer>
        </MobileFiltersDrawer>
      </div>
    </div>
  </StickyHeader>
}
