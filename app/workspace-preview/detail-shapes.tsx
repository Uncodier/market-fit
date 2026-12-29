import { createElement, type ComponentType } from 'react'
import { FormSections } from './FormSections'
import { AgentConnectorsShape } from '@/app/agents/AgentConnectorsShape'
import { ApplicationExplorerSkeleton } from '@/app/components/applications/application-skeletons'
import { AgentPageShape } from '@/app/agents/AgentPageShape'
import { CanvasEditorSkeleton } from '@/app/components/canvas/editor/CanvasEditorSkeleton'
import { CrmDetailBody } from '@/app/components/skeletons/crm-detail-body'
import { Skeleton } from '@/app/components/ui/skeleton'
import { ContentSkeleton } from '@/app/content/[id]/content-detail-skeleton'
import { ExperimentSkeleton } from '@/app/experiments/[id]/ExperimentSkeleton'
import { DossierSkeleton } from '@/app/hr/people-skeletons'
import { ContractDetailSkeleton, ContractEditorSkeleton } from '@/app/contracts/skeletons'
import { ContractDetailSkeleton as EmploymentContractSkeleton } from '@/app/hr/contracts/ContractsSkeleton'
import { CandidateSkeleton, RecruitmentSkeleton } from '@/app/hr/recruitment/skeletons'
import { PurchaseDocumentSkeleton } from '@/app/purchases/requests/PurchaseDocumentSkeleton'
import { RecordDetailSkeleton } from '@/app/records/[id]/components/RecordDetailSkeleton'
import { RequirementSkeleton } from '@/app/requirements/[id]/RequirementSkeleton'
import { SaleInvoiceSkeleton } from '@/app/sales/components/SaleInvoiceSkeleton'
import { ExpenseDocumentSkeleton } from '@/app/transactions/components/ExpenseDocumentSkeleton'
import { ToolbarShape } from './ToolbarShape'

export function EditorShape() {
  return <div className="grid h-full place-items-center bg-muted/50 p-4">
    <div className="w-full max-w-2xl space-y-5 rounded-xl border bg-background p-6">
      <Skeleton className="h-6 w-48" /><FormSections count={2} /><Skeleton className="ml-auto h-9 w-28" />
    </div>
  </div>
}

function FormDetail() {
  return <><ToolbarShape /><div className="mx-auto max-w-[880px] px-4 py-8 md:px-16"><FormSections count={3} /></div></>
}

function SplitDetail() {
  return <><ToolbarShape /><div className="grid gap-6 p-4 md:p-8 lg:grid-cols-[1fr_340px]">
    <div className="space-y-5"><Skeleton className="h-9 w-1/3" /><Skeleton className="h-40 w-full" /><Skeleton className="h-64 w-full" /></div>
    <FormSections count={2} />
  </div></>
}

function SimpleDetail() {
  return <div className="space-y-4 p-8"><Skeleton className="h-10 w-1/3" /><Skeleton className="h-64 w-full" /></div>
}

function DocumentDetail() {
  return <><ToolbarShape /><div className="p-4 md:p-6"><ExpenseDocumentSkeleton /></div></>
}

function CrmDetail() {
  return <><ToolbarShape /><CrmDetailBody /></>
}

function PurchaseDetail({ request = false }: { request?: boolean }) {
  return <><ToolbarShape /><div className="p-4 md:p-6">
    <div className={request ? 'mx-auto grid max-w-[1240px] gap-6 xl:grid-cols-[minmax(0,800px)_minmax(320px,1fr)]' : 'mx-auto max-w-[800px]'}>
      <PurchaseDocumentSkeleton />
      {request && <div className="space-y-4"><Skeleton className="h-9 rounded-full" />{[0, 1, 2].map(i => <Skeleton key={i} className="h-24 w-full" />)}</div>}
    </div>
  </div></>
}

// Literal parent and segment count matter: never use the index for a child URL.
const details = new Map<string, ComponentType>([
  ['/agents', AgentPageShape], ['/agents/tools', SplitDetail],
  ['/applications/database', () => <ApplicationExplorerSkeleton database />], ['/applications/repositories', ApplicationExplorerSkeleton],
  ['/bills', DocumentDetail], ['/campaigns', () => <><ToolbarShape /><CrmDetailBody campaign /></>], ['/canvas', CanvasEditorSkeleton],
  ['/catalog', CrmDetail], ['/catalog/modifier-groups', SimpleDetail], ['/connectors', FormDetail],
  ['/content', ContentSkeleton], ['/control-center', SplitDetail], ['/deals', CrmDetail],
  ['/employee', () => <DossierSkeleton route />], ['/hr/dossier', () => <DossierSkeleton route />],
  ['/contracts', ContractDetailSkeleton], ['/contracts/templates', () => <ContractDetailSkeleton library/>],
  ['/hr/candidates', CandidateSkeleton], ['/hr/jobs', () => <RecruitmentSkeleton opening/>],
  ['/experiments', ExperimentSkeleton], ['/hr/contracts', EmploymentContractSkeleton], ['/inventory/minimums', FormDetail],
  ['/inventory/movements', SimpleDetail], ['/leads', CrmDetail], ['/orders', SimpleDetail],
  ['/price-lists', SimpleDetail], ['/promotions', SimpleDetail], ['/purchases/orders', PurchaseDetail],
  ['/purchases/quotes', SplitDetail], ['/purchases/requests', () => <PurchaseDetail request />], ['/purchases/tenders', SplitDetail],
  ['/quotations', DocumentDetail], ['/records', RecordDetailSkeleton], ['/requirements', RequirementSkeleton],
  ['/sales', () => <><ToolbarShape /><div className="p-6"><SaleInvoiceSkeleton /></div></>],
  ['/segments', SplitDetail], ['/shipments', SimpleDetail], ['/subscriptions', FormDetail],
  ['/suppliers', SplitDetail], ['/transactions', DocumentDetail],
])

export default function DetailShape({ path }: { path: string }) {
  if (path === '/contracts/new') return <ContractEditorSkeleton/>
  if (path === '/purchases/requests/new' || path === '/purchases/tenders/new') return <EditorShape />
  if (path === '/agents/new') return <AgentPageShape draft />
  if (/^\/purchases\/tenders\/[^/]+\/edit$/.test(path)) return <EditorShape />
  if (/^\/agents\/[^/]+\/connectors$/.test(path)) return <AgentConnectorsShape />
  if (/^\/agents\/[^/]+\/[^/]+$/.test(path)) return <SplitDetail />
  const lastSlash = path.lastIndexOf('/')
  const Shape = details.get(path.slice(0, lastSlash))
  return Shape && lastSlash < path.length - 1 ? createElement(Shape) : null
}
