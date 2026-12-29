import type { ReactNode } from 'react'
import ChatLoading from '@/app/chat/loading'
import { AttendanceCollectionSkeleton, TimesheetsSkeleton } from '@/app/attendance/components/attendance-skeletons'
import { DatabaseListSkeleton, RepositoryListSkeleton } from '@/app/components/applications/application-skeletons'
import { BillingInfoSkeleton } from '@/app/components/billing/BillingInfoSkeleton'
import { CanvasLibrarySkeleton } from '@/app/components/canvas/library/CanvasLibrarySkeleton'
import { OnboardingSkeleton } from '@/app/components/dashboard/OnboardingSkeleton'
import { SkillsLoading } from '@/app/components/settings/skills-loading'
import {
  ChartOfAccountsTableSkeleton, ExpensesTableSkeleton, JournalEntriesTableSkeleton, ProcurementTableSkeleton,
  PurchasedSubscriptionsListSkeleton, SalesTableSkeleton, SubscriptionsListSkeleton,
} from '@/app/components/skeletons/collection-tables'
import { Skeleton } from '@/app/components/ui/skeleton'
import { SkeletonCard } from '@/app/components/ui/skeleton-card'
import { ConnectorCatalogueShape } from '@/app/connectors/catalogue-shape'
import { ContextFormSkeleton } from '@/app/context/ContextFormSkeleton'
import { ExperimentRowSkeleton } from '@/app/experiments/ExperimentRowSkeleton'
import { FinanceSkeleton } from '@/app/finance/components/finance-skeleton'
import { ContractsSkeleton } from '@/app/hr/contracts/ContractsSkeleton'
import { ContractsSkeleton as SalesContractsSkeleton } from '@/app/contracts/skeletons'
import { PendingReviewSkeleton, RecruitmentSkeleton } from '@/app/hr/recruitment/skeletons'
import { PeopleRouteSkeleton } from '@/app/hr/people-skeletons'
import { NotificationSkeleton } from '@/app/notifications/components/NotificationSkeleton'
import { PaymentsSkeleton } from '@/app/payments/PaymentsSkeleton'
import { PayrollRouteSkeleton } from '@/app/payroll/skeletons'
import { PosWorkspaceSkeleton } from '@/app/pos/components/PosWorkspaceSkeleton'
import { CheckInSkeleton } from '@/app/pos/check-in/CheckInSkeleton'
import { ProfileSkeleton } from '@/app/profile/components/ProfileSkeleton'
import { VisitFormSkeleton } from '@/app/visits/components/VisitFormSkeleton'
import { ToolbarShape } from './ToolbarShape'
import { FormSections } from './FormSections'

const wide = 'p-4 md:p-6 lg:p-8'
const form = 'mx-auto max-w-[880px] px-4 py-8 md:px-16'

function collection(body: ReactNode, spacing = wide) {
  return <div className="workspace-collection min-w-0 bg-muted/30">
    <ToolbarShape /><div className={spacing}>{body}</div>
  </div>
}

function FinderShape() {
  return <div className="flex h-full">
    <div className="w-full shrink-0 space-y-5 border-r p-4 md:w-[319px]">
      <Skeleton className="h-8 w-48 rounded-full" />
      {Array.from({ length: 7 }, (_, i) => <div key={i} className="space-y-2">
        <Skeleton className="h-4 w-28" /><Skeleton className="h-10 w-full" />
      </div>)}
    </div>
    <div className="hidden min-w-0 flex-1 md:block"><ToolbarShape />
      {Array.from({ length: 10 }, (_, i) => <div key={i} className="flex items-center gap-4 border-b px-6 py-3">
        <Skeleton className="size-8 rounded-full" /><Skeleton className="h-4 flex-1" /><Skeleton className="h-4 w-1/3" />
      </div>)}
    </div>
  </div>
}

export default function SecondaryShape({ path, tab, view, clause, pending }: {
  path: string; tab: string | null; view?: string | null; clause?: boolean; pending?: boolean
}): ReactNode {
  switch (path) {
    case '/pos': return <PosWorkspaceSkeleton />
    case '/pos/check-in': return collection(<CheckInSkeleton />, 'bg-muted/20')
    case '/chat': return <ChatLoading />
    case '/canvas': return collection(<CanvasLibrarySkeleton mode="grid" />, 'bg-background p-4 sm:p-8')
    case '/people': return <FinderShape />
    case '/finance': return <FinanceSkeleton toolbar />
    case '/payments': return <PaymentsSkeleton toolbar />
    case '/accounting': return collection(<ChartOfAccountsTableSkeleton />, 'mx-auto max-w-[1200px] p-4 md:p-6 md:px-8')
    case '/accounting/entries': return collection(<JournalEntriesTableSkeleton />, 'mx-auto max-w-[1400px] p-4 md:p-6 md:px-8')
    case '/accounts-receivable':
    case '/accounts-payable': return collection(<SubscriptionsListSkeleton />)
    case '/sales': return collection(<SalesTableSkeleton />, 'py-4 md:p-8')
    case '/transactions': return collection(<ExpensesTableSkeleton />, 'p-4 md:p-6')
    case '/sales-home': return <div className="grid gap-4 p-8 md:grid-cols-3">
      {[0, 1, 2].map(i => <SkeletonCard key={i} className="min-h-56" />)}
    </div>
    case '/profile': return <ProfileSkeleton />
    case '/billing': return collection(<BillingInfoSkeleton />, form)
    case '/context': return collection(<ContextFormSkeleton tab={tab ?? 'branding'} />, form)
    case '/integrations': return collection(<FormSections count={1} />, form)
    case '/security': return collection(<FormSections count={2} />, form)
    case '/skills': return <SkillsLoading kind={tab === 'manage' ? 'managed' : tab === 'makinari-skills' ? 'system' : 'community'} />
    case '/connectors': return <ConnectorCatalogueShape fullPage />
    case '/connectors/callback': return <div className={form}><Skeleton className="h-24 w-full" /></div>
    case '/contracts': return <SalesContractsSkeleton route board={view === 'board'}/>
    case '/contracts/templates': return <SalesContractsSkeleton route kind={clause ? 'clause' : 'template'} board={view === 'board'}/>
    case '/hr': return <PeopleRouteSkeleton />
    case '/hr/recruitment': return <RecruitmentSkeleton/>
    case '/hr/jobs': return <RecruitmentSkeleton section="Jobs"/>
    case '/hr/candidates': return <RecruitmentSkeleton section="Candidates"/>
    case '/hr/applications': return <RecruitmentSkeleton section="Applications"/>
    case '/hr/interviews': return <RecruitmentSkeleton section="Interviews"/>
    case '/hr/offers': return pending ? <PendingReviewSkeleton/> : <RecruitmentSkeleton section="Offers"/>
    case '/organization-chart': return <PeopleRouteSkeleton chart />
    case '/hr/contracts': return <ContractsSkeleton />
    case '/attendance': return <AttendanceCollectionSkeleton label="Loading attendance" view={view === 'shifts' || view === 'corrections' ? view : 'records'} />
    case '/attendance/corrections':
    case '/attendance/open-shifts': return <AttendanceCollectionSkeleton label="Loading attendance" view={path === '/attendance/corrections' ? 'corrections' : 'shifts'} />
    case '/attendance/timesheets': return <TimesheetsSkeleton label="Loading" />
    case '/payroll': return <PayrollRouteSkeleton view="runs" />
    case '/payroll/accounting': return <PayrollRouteSkeleton view="accounting" />
    case '/applications':
    case '/applications/database': return collection(<DatabaseListSkeleton viewMode="kanban" />, 'p-4 md:p-8')
    case '/applications/repositories': return collection(<RepositoryListSkeleton viewMode="table" />, 'p-4 md:p-8')
    case '/notifications': return <div className="space-y-3 p-4 md:p-8">{[0, 1, 2, 3].map(i => <NotificationSkeleton key={i} />)}</div>
    case '/experiments': return collection([0, 1, 2].map(i => <ExperimentRowSkeleton key={i} />), 'space-y-4 px-4 py-8 md:px-16')
    case '/copywriting': return collection(Array.from({ length: 6 }, (_, i) => <SkeletonCard key={i} className="min-h-44 min-w-0 rounded-xl shadow-none" headerClassName="p-4" contentClassName="px-4" contentLines={3} />),
      'grid gap-4 px-4 pt-6 sm:grid-cols-2 lg:px-8 xl:grid-cols-3 2xl:grid-cols-4')
    case '/content/deepResearch': return collection(<Skeleton className="mx-auto h-12 max-w-3xl" />)
    case '/onboarding': return <div className="mx-auto max-w-3xl py-8"><OnboardingSkeleton showCards /></div>
    case '/visits':
    case '/visits/new': return <div className="flex h-full items-center justify-center p-4"><VisitFormSkeleton /></div>
    case '/records/shared': return <div className="mx-auto max-w-3xl space-y-4 p-6"><Skeleton className="h-8 w-48" /><FormSections count={2} /></div>
    case '/inventory/minimums': return collection(<ProcurementTableSkeleton columns={6} minWidth="min-w-[1000px]" />)
    case '/purchases/orders':
    case '/purchases/procurement/approvals': return collection(<ProcurementTableSkeleton columns={6} />)
    case '/purchases/quotes': return collection(<ProcurementTableSkeleton columns={5} />)
    case '/purchases/subscriptions': return collection(<PurchasedSubscriptionsListSkeleton />)
    case '/purchases/rules': return collection(<FormSections count={3} />, form)
    case '/purchases/library': return collection(Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="aspect-video" />), 'grid gap-6 p-6 md:grid-cols-2 lg:grid-cols-3')
    default: return null
  }
}
