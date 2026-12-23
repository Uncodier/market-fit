// Exact URLs only. A visual match never grants access or starts a read.
const screens = {
  '/leads': 'leads',
  '/deals': 'deals',
  '/control-center': 'controlCenter',
  '/orders': 'orders',
  '/order-lines': 'orderLines',
  '/quotations': 'quotations',
  '/subscriptions': 'subscriptions',
  '/bills': 'bills',
  '/inventory': 'inventory',
  '/inventory/movements': 'inventoryMovements',
  '/inventory/transfers': 'inventoryTransfers',
  '/shipments': 'shipments',
  '/reservations': 'reservations',
  '/suppliers': 'suppliers',
  '/purchases/requests': 'purchaseRequests',
  '/purchases/tenders': 'procurementTenders',
  '/robots?mode=workflow': 'workflows',
  '/campaigns': 'campaigns',
  '/segments': 'segments',
  '/assets': 'assets',
  '/content': 'content',
  '/promotions': 'promotions',
  '/catalog': 'catalog',
  '/catalog/modifier-groups': 'modifierGroups',
  '/price-lists': 'priceLists',
  '/records': 'records',
  '/requirements': 'requirements',
  '/agents': 'agentsConfiguration',
} as const

export type StartupScreen = typeof screens[keyof typeof screens]

export function startupScreen(pathname: string, search: string): StartupScreen | undefined {
  const signature = search ? `${pathname}?${search}` : pathname
  return Object.hasOwn(screens, signature) ? screens[signature as keyof typeof screens] : undefined
}
