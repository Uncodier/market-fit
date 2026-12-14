import type { useOptionalScreenAccess } from '@/app/context/ScreenAccessContext'
import type { McpCatalogTool } from '@/app/components/workflows/types'
import { getParentScreenKey } from '@/app/config/navigation-areas'
import type { AssistantAction } from './assistant-actions'

type Access = Pick<NonNullable<ReturnType<typeof useOptionalScreenAccess>>, 'isReady' | 'verifiedWorkspaceLists' | 'canAccessNavKey'>
type Site = { id: string; user_id: string } | null | undefined

/** Presentation only. Use current Team access and the API's policy for this native definition. */
export function allowedWorkspaceTools(catalog: readonly McpCatalogTool[], access: Access | null, site: Site) {
  const scope = access?.verifiedWorkspaceLists
  if (!site || !access?.isReady || !scope || scope.siteId !== site.id ||
    !access.canAccessNavKey('robots') || !access.canAccessNavKey('aiWorkspace')) return []
  return catalog.filter(({ screenPolicy: policy }) => policy && policy.screens.length > 0 &&
    (!policy.adminOnly || scope.isAdmin) && (!policy.siteOwnerOnly || (scope.isAdmin && site.user_id === scope.actorId)) &&
    policy.screens.every(key => access.canAccessNavKey(key)))
}

export function visibleWorkspaceActions(actions: readonly AssistantAction[], allowed: readonly McpCatalogTool[]) {
  const names = new Set(allowed.map(tool => tool.name))
  return actions.filter(action => action.tools.length && action.tools.every(name => names.has(name)))
}

/** Each mapped tool appears even if nobody has written a preset for it. Discovery is not execution. */
export function screenToolActions(navKey: string | undefined, allowed: readonly McpCatalogTool[], screenTitle?: string): AssistantAction[] {
  if (!navKey) return []
  const parent = getParentScreenKey(navKey)
  return allowed.filter(tool => {
    if (!tool.screenPolicy?.screens.length) return false
    // An explicit empty map is authoritative. Only pre-relevance catalogs use the old placement.
    return (tool.relevantScreens ?? tool.screenPolicy.screens).some(key => key === navKey || key === parent)
  }).map(tool => ({
    label: tool.label || tool.name,
    detail: tool.actions?.length ? `${tool.name}: ${tool.actions.join(', ')}` : tool.name,
    prompt: `How can I use ${tool.name}${screenTitle ? ` for ${screenTitle}` : ''}? Explain the relevant operations and what information you need from me. Do not assume you can see a selected record. Do not run an operation or make changes.`,
    tools: [tool.name],
  }))
}
