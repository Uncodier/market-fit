import { workspaceScreenRoot, workspaceScreenTitle } from './workspace-screen'
import { resolveInstanceIdParam } from './robots-instance'

export interface HistoryItem {
  path: string
  label: string
  timestamp: number
}

export type BreadcrumbEvent =
  | { type: 'navigate'; path: string; label: string; timestamp?: number }
  | { type: 'update'; title?: string | null; parent?: { title: string; path: string }; path?: string; section?: string }
  | { type: 'reset' }

const ID_PARAMS = [
  'id', 'agentId', 'conversationId', 'leadId', 'segmentId', 'campaignId',
  'experimentId', 'requirementId', 'contentId', 'saleId', 'robotId', 'instance', 'instance_id', 'instanceId',
]

const SECTION_TITLES: Record<string, string> = {
  '/': 'Dashboard',
  '/chat': 'Chat',
  '/leads': 'Leads',
  '/catalog': 'Catalog',
  '/orders': 'Orders',
  '/campaigns': 'Campaigns',
  '/content': 'Content',
  '/segments': 'Segments',
  '/agents': 'Agents',
  '/robots': 'Agents',
  '/control-center': 'Control Center',
  '/sales': 'Sales',
  '/deals': 'Deals',
  '/shipments': 'Shipments',
  '/requirements': 'Requirements',
  '/experiments': 'Experiments',
  '/promotions': 'Promotions',
  '/price-lists': 'Price Lists',
  '/inventory': 'Inventory',
  '/subscriptions': 'Subscriptions',
  '/accounts-receivable': 'Accounts Receivable',
  '/accounts-payable': 'Accounts Payable',
  '/reservations': 'Reservations',
  '/visits': 'Visits',
  '/applications/database': 'Database',
  '/applications/repositories': 'Code',
  '/buyer': 'Buyer',
}

/** Sidebar screens are roots even when their URLs contain grouping segments. */
const NESTED_SECTION_TITLES: Record<string, string> = {
  '/purchases/requests': 'Purchase Requests',
  '/purchases/tenders': 'Tenders',
  '/purchases/rules': 'Procurement Rules',
  '/purchases/procurement/approvals': 'Approvals',
  '/purchases/orders': 'Online purchases',
  '/purchases/quotes': 'Quotations',
  '/purchases/subscriptions': 'Subscriptions',
  '/purchases/library': 'Digital purchases',
  '/settings/procurement': 'Procurement Settings',
  '/inventory/minimums': 'Inventory minimums',
}

export function getScreenKey(fullPath: string): string {
  const [pathname, search] = fullPath.split('?')
  const params = new URLSearchParams(search || '')
  if (pathname === '/chat' && params.get('conversationId')) {
    return `/chat?conversationId=${params.get('conversationId')}`
  }
  const instance = pathname === '/robots' && resolveInstanceIdParam(params)
  if (instance) return `/robots?instance=${instance}`
  const idParts: string[] = []
  for (const param of ID_PARAMS) {
    if (params.has(param)) {
      idParts.push(`${param}=${params.get(param)}`)
    }
  }
  idParts.sort()
  return `${pathname}${idParts.length > 0 ? `?${idParts.join('&')}` : ''}`
}

export function getSection(fullPath: string): string {
  const pathname = fullPath.split('?')[0]
  const screenRoot = workspaceScreenRoot(pathname)
  if (screenRoot) return screenRoot
  const nestedSection = Object.keys(NESTED_SECTION_TITLES).find(section =>
    pathname === section || pathname.startsWith(`${section}/`))
  if (nestedSection) return nestedSection
  const segments = pathname.split('/').filter(Boolean)
  if (segments.length === 0) return '/'
  if (segments[0] === 'applications' && segments[1] === 'database') {
    return '/applications/database'
  }
  if (segments[0] === 'applications' && segments[1] === 'repositories') {
    return '/applications/repositories'
  }
  return `/${segments[0]}`
}

export function hasId(fullPath: string): boolean {
  const [pathname, search] = fullPath.split('?')
  const segments = pathname.split('/').filter(Boolean)
  const sectionSegmentsCount = getSection(fullPath).split('/').filter(Boolean).length
  const params = new URLSearchParams(search || '')
  if (pathname === '/robots' && resolveInstanceIdParam(params) === 'new') return false
  return segments.length > sectionSegmentsCount || ID_PARAMS.some((param) => params.has(param))
}

export function isAgentSessionDetail(path: string): boolean {
  if (getSection(path) !== '/robots' || !hasId(path)) return false
  const params = new URLSearchParams(path.split('?')[1])
  const mode = params.get('mode')
  return mode !== 'workflow' && mode !== 'imprenta' && params.get('artifact') !== 'true'
}

export function isReturnableDetail(path: string): boolean {
  return hasId(path) && ['/chat', '/robots', '/control-center'].includes(getSection(path))
}

function sectionRootItem(item: HistoryItem, timestamp?: number): HistoryItem {
  const section = getSection(item.path)
  const label = !hasId(item.path) && item.label.trim()
    ? item.label
    : (workspaceScreenTitle(section) || NESTED_SECTION_TITLES[section] || SECTION_TITLES[section] || item.label)
  return {
    path: section,
    label,
    timestamp: timestamp ?? item.timestamp,
  }
}

export function enforceInvariants(items: HistoryItem[]): HistoryItem[] {
  if (items.length === 0) return items

  const last = items[items.length - 1]
  const section = getSection(last.path)
  if (!hasId(last.path)) return [last]
  // Agent tabs are siblings, not ancestors. Repair old trails that used a
  // previously selected session (or its title) as the parent.
  if (isAgentSessionDetail(last.path)) {
    return [item('/robots', SECTION_TITLES['/robots'], last.timestamp - 1), last]
  }
  // Repair persisted trails created when Purchases was treated as a real screen.
  if (section.startsWith('/purchases/')) {
    items = items.filter(entry => entry.path.split('?')[0] !== '/purchases')
  }

  const result: HistoryItem[] = [items[0]]
  for (let i = 1; i < items.length; i++) {
    const prev = result[result.length - 1]
    const curr = items[i]
    if (getScreenKey(prev.path) === getScreenKey(curr.path)) {
      result[result.length - 1] = curr
      continue
    }
    if (!isReturnableDetail(curr.path) && prev.label.trim().toLowerCase() === curr.label.trim().toLowerCase()) {
      result[result.length - 1] = curr
      continue
    }
    result.push(curr)
  }
  return result.slice(-5)
}

function item(path: string, label: string, timestamp: number): HistoryItem {
  return { path, label, timestamp }
}

export function reduceBreadcrumb(items: HistoryItem[], event: BreadcrumbEvent): HistoryItem[] {
  if (event.type === 'reset') return []

  if (event.type === 'navigate') {
    const timestamp = event.timestamp || Date.now()
    const newItem = item(event.path, event.label, timestamp)
    const currentSection = getSection(event.path)
    const isRoot = !hasId(event.path)

    if (isRoot) {
      return enforceInvariants([newItem])
    }

    if (isAgentSessionDetail(event.path)) return enforceInvariants([newItem])

    if (isReturnableDetail(event.path)) {
      const existingIndex = items.findIndex(entry => getScreenKey(entry.path) === getScreenKey(event.path))
      if (existingIndex > 0) {
        return enforceInvariants([...items.slice(0, existingIndex), newItem])
      }
      const previous = items[items.length - 1]
      if (previous && existingIndex === -1) {
        // Switching between sibling details keeps the original way back to the list.
        const trail = getSection(previous.path) === currentSection && hasId(previous.path)
          ? items.slice(0, -1)
          : items
        if (trail.length) return enforceInvariants([...trail, newItem])
      }
      const mode = currentSection === '/robots' ? new URLSearchParams(event.path.split('?')[1]).get('mode') : null
      const root = mode === 'workflow' || mode === 'imprenta' ? `/robots?mode=${mode}` : currentSection
      return [item(root, workspaceScreenTitle(root) || SECTION_TITLES[currentSection], timestamp - 1), newItem]
    }

    if (items.length === 0) {
      return enforceInvariants([newItem])
    }

    const lastItem = items[items.length - 1]
    const lastSection = getSection(lastItem.path)

    if (getScreenKey(event.path) === getScreenKey(lastItem.path)) {
      return enforceInvariants([...items.slice(0, -1), newItem])
    }

    if (currentSection === lastSection && hasId(lastItem.path)) {
      return enforceInvariants([...items.slice(0, -1), newItem])
    }

    if (currentSection === lastSection && !hasId(lastItem.path)) {
      return enforceInvariants([...items, newItem])
    }

    // When jumping to a detail page of a DIFFERENT section, 
    // the origin should be the root of the NEW section, not the old section.
    const originPath = currentSection
    const origin = sectionRootItem({ path: originPath, label: '', timestamp: timestamp - 1 }, timestamp - 1)
    return enforceInvariants([origin, newItem])
  }

  if (event.type === 'update') {
    if (items.length === 0) return items

    let targetPath = event.path || undefined
    if (!targetPath && typeof window !== 'undefined') {
      targetPath = `${window.location.pathname}${window.location.search}`
    }

    const newItems = [...items]
    const lastItem = newItems[newItems.length - 1]
    const isTargetingLast = !targetPath || getScreenKey(targetPath) === getScreenKey(lastItem.path)

    if (isTargetingLast && event.title) {
      newItems[newItems.length - 1] = {
        ...lastItem,
        label: event.title,
        ...(targetPath && !isReturnableDetail(lastItem.path) ? { path: targetPath } : {}),
      }
    }

    if (event.parent && isTargetingLast) {
      const currentSection = getSection(lastItem.path)
      const parentSection = getSection(event.parent.path)
      const hasCrossSectionOrigin =
        newItems.length > 1 && getSection(newItems[newItems.length - 2].path) !== currentSection

      if (parentSection === currentSection && !hasCrossSectionOrigin) {
        const prevItem = newItems.length > 1 ? newItems[newItems.length - 2] : null
        if (prevItem && getScreenKey(prevItem.path) === getScreenKey(event.parent.path)) {
          newItems[newItems.length - 2] = { ...prevItem, label: event.parent.title }
        } else if (!prevItem || getSection(prevItem.path) === currentSection) {
          newItems.splice(newItems.length - 1, 0, {
            path: event.parent.path,
            label: event.parent.title,
            timestamp: lastItem.timestamp - 1,
          })
        }
      }
    }

    return enforceInvariants(newItems)
  }

  return items
}
