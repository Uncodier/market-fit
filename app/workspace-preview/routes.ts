import { getNavKeyForPath } from '@/lib/auth/screen-access'
import type { DirectoryScreen } from './loaders/directories'
import type { WorkspacePreviewLoader } from './types'
import { startupScreen, type StartupScreen } from './startup-screens'

export interface PreviewRoute<T extends StartupScreen = StartupScreen> { screen: T; load: WorkspacePreviewLoader }
const directory = <T extends DirectoryScreen>(screen: T): PreviewRoute<T> => ({ screen,
  load: async input => (await import('./loaders/directories')).directoryPreview(screen, input),
})

// Keep loader objects stable across renders, and require the canonical nav key too.
const routes: { [K in StartupScreen]: PreviewRoute<K> } = {
  leads: { screen: 'leads', load: async input => (await import('./loaders/crm')).leadsPreview(input) },
  deals: { screen: 'deals', load: async input => (await import('./loaders/crm')).dealsPreview(input) },
  controlCenter: { screen: 'controlCenter', load: async input => (await import('./loaders/crm')).tasksPreview(input) },
  orders: { screen: 'orders', load: async input => (await import('./loaders/operations')).ordersPreview(input) },
  orderLines: { screen: 'orderLines', load: async input => (await import('./loaders/order-lines')).orderLinesPreview(input) },
  quotations: { screen: 'quotations', load: async input => (await import('./loaders/finance')).quotationsPreview(input) },
  subscriptions: { screen: 'subscriptions', load: async input => (await import('./loaders/documents')).subscriptionsPreview(input) },
  bills: { screen: 'bills', load: async input => (await import('./loaders/documents')).billsPreview(input) },
  inventory: { screen: 'inventory', load: async input => (await import('./loaders/operations')).inventoryPreview(input) },
  inventoryMovements: { screen: 'inventoryMovements', load: async input => (await import('./loaders/operations')).inventoryMovementsPreview(input) },
  inventoryTransfers: { screen: 'inventoryTransfers', load: async input => (await import('./loaders/operations')).inventoryTransfersPreview(input) },
  shipments: { screen: 'shipments', load: async input => (await import('./loaders/operations')).shipmentsPreview(input) },
  reservations: { screen: 'reservations', load: async input => (await import('./loaders/operations')).reservationsPreview(input) },
  suppliers: { screen: 'suppliers', load: async input => (await import('./loaders/buying')).suppliersPreview(input) },
  purchaseRequests: { screen: 'purchaseRequests', load: async input => (await import('./loaders/buying')).purchaseRequestsPreview(input) },
  procurementTenders: { screen: 'procurementTenders', load: async input => (await import('./loaders/buying')).procurementTendersPreview(input) },
  workflows: { screen: 'workflows', load: async input => (await import('./loaders/operations')).robotsPreview(input) },
  campaigns: directory('campaigns'),
  segments: directory('segments'),
  assets: directory('assets'),
  content: directory('content'),
  promotions: directory('promotions'),
  catalog: directory('catalog'),
  modifierGroups: directory('modifierGroups'),
  priceLists: directory('priceLists'),
  records: directory('records'),
  requirements: directory('requirements'),
  agentsConfiguration: directory('agentsConfiguration'),
}

export function workspacePreviewRoute(pathname: string, search: string): PreviewRoute | undefined {
  const screen = startupScreen(pathname, search)
  return screen && getNavKeyForPath(pathname, new URLSearchParams(search)) === screen ? routes[screen] : undefined
}
