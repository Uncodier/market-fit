'use client'

import { useCampaignMobile } from '@/app/campaigns/use-campaign-mobile'
import { ToolbarShape } from './ToolbarShape'
import type { ReactNode } from 'react'
import { AssetCardSkeleton } from '@/app/assets/components/AssetCardSkeleton'
import { CampaignsKanbanSkeleton } from '@/app/campaigns/components/CampaignsKanbanSkeleton'
import { AgentDirectoryShape } from '@/app/components/agents/agent-directory-shape'
import {
  BillsTableSkeleton, CampaignsTableSkeleton, CatalogRowsSkeleton, InventoryLevelsSkeleton,
  ModifierGroupsTableSkeleton, MovementsTableSkeleton, OrderLinesTableSkeleton, PriceListsTableSkeleton,
  ProcurementTableSkeleton, PromotionsTableSkeleton, QuotesTableSkeleton, RequirementsTableSkeleton,
  ReservationsTableSkeleton, SegmentsTableSkeleton, ShipmentsTableSkeleton, SubscriptionsListSkeleton,
} from '@/app/components/skeletons/collection-tables'
import { TrendCardPlaceholders } from '@/app/components/trends/TrendCardPlaceholders'
import { WorkflowSkeleton } from '@/app/components/skeletons/workflow-skeleton'
import { Skeleton } from '@/app/components/ui/skeleton'
import { ContentSkeleton } from '@/app/content/components/ContentSkeleton'
import { ContentBoardColumns } from '@/app/content/components/ContentBoardColumns'
import { ControlCenterSkeleton } from '@/app/control-center/components/ControlCenterSkeleton'
import { DealsKanbanSkeleton } from '@/app/deals/components/DealsKanbanSkeleton'
import { LeadsTableSkeleton } from '@/app/leads/components/LeadsTableSkeleton'
import { OrdersKanbanSkeleton } from '@/app/orders/components/OrdersKanbanSkeleton'
import { ProcurementToolbarShape } from '@/app/purchases/procurement/ui/toolbar-shape'
import { procurementBody, procurementRoot } from '@/app/purchases/procurement/ui/workspace-layout'
import { RecordsStartupFrame } from '@/app/records/components/RecordsStartupFrame'
import { ReservationPeriodSkeleton } from '@/app/reservations/components/ReservationPeriodSkeleton'
import type { StartupScreen } from './startup-screens'

function AssetsGrid() {
  return <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
    {Array.from({ length: 8 }, (_, i) => <AssetCardSkeleton key={i} />)}
  </div>
}

function ContentBoard() {
  return <ContentBoardColumns trends={<>
      <div className="flex items-center justify-between rounded-t-md border bg-background p-3">
        <Skeleton className="h-5 w-20" /><Skeleton className="h-6 w-14" />
      </div>
      <div className="rounded-b-md border-x border-b bg-muted/30 p-2"><TrendCardPlaceholders /></div>
    </>}><ContentSkeleton /></ContentBoardColumns>
}

function Campaigns() {
  const mobile = useCampaignMobile()
  if (mobile !== null) return mobile ? <CampaignsKanbanSkeleton /> : <div className="p-8"><CampaignsTableSkeleton /></div>

  // One set of placeholders: cards on narrow screens, six columns on desktop.
  // CSS knows the viewport before the server markup has hydrated.
  return <div data-campaign-pending className="p-4 md:p-8">
    <div className="w-80 max-w-full space-y-3 md:w-full md:space-y-0 md:overflow-hidden md:rounded-xl md:border md:bg-card">
      <div className="flex h-10 items-center justify-between px-3 md:border-b">
        <Skeleton className="h-4 w-24" /><Skeleton className="h-4 w-12" />
      </div>
      {Array.from({ length: 6 }, (_, index) => <div key={index}
        className="grid grid-cols-2 gap-3 rounded-xl border bg-card p-4 md:grid-cols-6 md:items-center md:rounded-none md:border-0 md:border-b md:last:border-b-0">
        <Skeleton className="col-span-2 h-5 w-3/4 md:col-span-1 md:h-9" />
        <Skeleton className="h-4 w-16" /><Skeleton className="h-4 w-20" />
        <Skeleton className="col-span-2 h-14 md:col-span-1 md:h-4" />
        <Skeleton className="h-4 w-12" /><Skeleton className="ml-auto h-4 w-16" />
      </div>)}
    </div>
  </div>
}

function InventoryMovements() {
  return <div className="space-y-4">
    <Skeleton className="h-5 w-44" />
    <Skeleton className="h-4 w-3/4" />
    <Skeleton className="h-4 w-40" />
    <MovementsTableSkeleton />
  </div>
}

function InventoryTransfers() {
  return <div className="space-y-4">
    <Skeleton className="h-4 w-3/4" />
    <MovementsTableSkeleton />
  </div>
}

// Keep this graph provider-free. Never import a page, interactive toolbar or data loader here.
const tables = 'p-4 md:p-6'
const wide = 'p-4 md:p-6 lg:p-8'
const board = 'py-4 md:py-8'
const layouts = {
  leads: [LeadsTableSkeleton, 'py-4 md:p-8'],
  deals: [DealsKanbanSkeleton, board],
  orders: [OrdersKanbanSkeleton, board],
  orderLines: [OrderLinesTableSkeleton, 'p-4 md:p-8'],
  quotations: [QuotesTableSkeleton, tables],
  subscriptions: [SubscriptionsListSkeleton, wide],
  bills: [BillsTableSkeleton, 'px-6 py-4'],
  inventory: [InventoryLevelsSkeleton, tables],
  inventoryMovements: [InventoryMovements, 'px-6 py-4'],
  inventoryTransfers: [InventoryTransfers, 'px-4 py-6 lg:px-8'],
  shipments: [ShipmentsTableSkeleton, 'py-4 md:p-6'],
  reservations: [ReservationsTableSkeleton, wide],
  campaigns: [Campaigns, ''],
  segments: [SegmentsTableSkeleton, 'p-8'],
  assets: [AssetsGrid, 'p-4 md:p-8'],
  content: [ContentBoard, 'px-4 py-8 md:px-8'],
  promotions: [PromotionsTableSkeleton, tables],
  catalog: [CatalogRowsSkeleton, 'p-4 md:p-6 space-y-4 bg-background'],
  modifierGroups: [ModifierGroupsTableSkeleton, tables],
  priceLists: [PriceListsTableSkeleton, tables],
  requirements: [RequirementsTableSkeleton, 'py-4 md:p-8'],
  workflows: [WorkflowSkeleton, ''],
} as const

type FrameProps = { screen: StartupScreen; children?: ReactNode }

function ScreenContent({ screen, children }: FrameProps) {
  if (screen === 'records') return <RecordsStartupFrame>{children}</RecordsStartupFrame>
  if (screen === 'agentsConfiguration') return children ?? <AgentDirectoryShape />
  if (screen === 'controlCenter') return children ?? <ControlCenterSkeleton sidebarLeft="var(--workspace-sidebar-inset, 0px)" />
  if (screen === 'suppliers' || screen === 'purchaseRequests' || screen === 'procurementTenders') {
    const requests = screen === 'purchaseRequests'
    return <div className={`${procurementRoot} bg-muted/30`}>
      <div aria-hidden="true" className="flex min-h-[var(--workspace-header-height)] shrink-0 items-center border-b bg-background px-4 lg:px-8">
        <ProcurementToolbarShape />
      </div>
      <div className={procurementBody}>
        {children ?? <ProcurementTableSkeleton columns={requests ? 6 : 4} minWidth={requests ? 'min-w-[900px]' : undefined} />}
      </div>
    </div>
  }

  const [Shape, spacing] = layouts[screen]
  return <div className="workspace-collection flex pb-0 h-[calc(100dvh-var(--topbar-height,64px))] min-w-0 flex-col bg-muted/30">
    <ToolbarShape />
    {screen === 'reservations' && <ReservationPeriodSkeleton />}
    <div className={`min-h-0 min-w-0 flex-1 overflow-auto max-md:pb-[var(--workspace-dock-space,1rem)] ${spacing}`}>{children ?? <Shape />}</div>
  </div>
}

export function WorkspaceScreenFrame({ screen, children }: FrameProps) {
  if (children != null || screen === 'records') return <ScreenContent screen={screen}>{children}</ScreenContent>
  return <div role="status" aria-label="Loading" aria-busy="true" data-workspace-skeleton={screen}
    className="min-w-0 overflow-hidden motion-reduce:[&_.animate-pulse]:animate-none">
    <div aria-hidden="true" className="h-[calc(100dvh-var(--topbar-height,64px))] overflow-hidden">
      <ScreenContent screen={screen} />
    </div>
  </div>
}
