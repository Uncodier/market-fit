"use client"

import { createContext, useContext, useMemo, type ReactNode } from "react"
import { useOptionalSite } from "@/app/context/SiteContext"
import { useOptionalPermissions } from "@/app/context/PermissionContext"
import { isAdminScreenRole, isScreenBlocked } from "@/lib/auth/screen-access"
import type { AllowedWorkspaceListScope, ScreenScope } from '@/lib/permissions/workspace-screen-scope'
import type { WorkspaceRequestScope } from './site-types'
import { useWorkspaceAccessSnapshot, WorkspaceAccessSnapshot } from './WorkspaceAccessSnapshot'
import { createConversationListCache } from '@/app/providers/conversation-list-cache'
import type { CanvasFeatures } from '@/app/canvas/use-canvas-features'
import { isKnownDemoSite } from '@/lib/demo-data/registry'

type ScreenAccessContextValue = {
  canvasFeatures?: CanvasFeatures
  conversationListCache?: ReturnType<typeof createConversationListCache>
  blockedScreens: string[]
  isSiteAdmin: boolean
  isReady: boolean
  canAccessNavKey: (key: string) => boolean
  canDiscoverCanvas?: boolean
  screenScopeStatus: 'loading' | ScreenScope['status']
  verifiedListScope?: WorkspaceRequestScope
  /** Verified once per selection/invalidation. Callers still check their own screen key. */
  verifiedWorkspaceLists?: AllowedWorkspaceListScope
  legacyListAllowed: boolean
  legacyWorkspaceListsAllowed: boolean
  retryScreenScope: () => void
}

const ScreenAccessContext = createContext<ScreenAccessContextValue | null>(null)

export function ScreenAccessProvider({ children }: { children: ReactNode }) {
  const shared = useWorkspaceAccessSnapshot()
  // Also support standalone consumers; the full workspace already has a single
  // snapshot above both providers, so never schedule a second read here.
  return shared ? <ScreenProjection>{children}</ScreenProjection> :
    <WorkspaceAccessSnapshot><ScreenProjection>{children}</ScreenProjection></WorkspaceAccessSnapshot>
}

function ScreenProjection({ children }: { children: ReactNode }) {
  const site = useOptionalSite()
  const permissions = useOptionalPermissions()
  const { actor, siteId, read, retry: retryScreenScope } = useWorkspaceAccessSnapshot()!
  const current = site?.currentSite?.id
  // Keep the identity of a verified read stable through settings hydration, but
  // never reuse it for a new proof (even when the role has not changed).
  const verifiedWorkspaceLists = useMemo(() => actor && siteId && read?.status === 'ready' && !read.locationRestricted
    ? { actorId: actor, siteId, blockedScreens: read.blockedScreens, isAdmin: isAdminScreenRole(read.role) } : undefined,
  [actor, siteId, read])
  const value = useMemo<ScreenAccessContextValue>(() => {
    const loaded = read?.status === 'ready' || read?.status === 'legacy' ? read : null
    const demo = !!current?.startsWith('demo-')
    const role = loaded?.role ?? null
    const blockedScreens = loaded?.blockedScreens ?? []
    const flags = current === siteId && loaded?.status === 'ready' && !isScreenBlocked(loaded.role, blockedScreens, 'canvases') ? loaded.canvas : undefined
    const canvas = { editor: !!flags?.editor, assistant: !!flags?.assistant, media: !!flags?.media,
      transcription: flags?.transcription === true && !isScreenBlocked(role, blockedScreens, 'assets'),
      screen_assistant: current === siteId && loaded?.status === 'ready' && loaded.screenAssistant === true,
      loading: !!actor && !!siteId && !read, unavailable: read?.status === 'unavailable', retry: retryScreenScope }
    // Capabilities are for the old membership-only navigation projection. A
    // missing/failed/mismatched read must never promote an independent list.
    const isSiteAdmin = isAdminScreenRole(role) || ((demo || loaded?.status === 'legacy') &&
      permissions?.siteId === current && isAdminScreenRole(permissions?.capabilities?.role))
    // Demo discovery opens a local collection; it must not grant a live editor capability.
    const demoCanvas = isKnownDemoSite(current)
    const canAccessNavKey = (key: string) => (key !== 'canvases' || demoCanvas || canvas.editor) && !isScreenBlocked(isSiteAdmin ? 'admin' : role, blockedScreens, key)
    const verifiedListScope = verifiedWorkspaceLists && canAccessNavKey('chat') ? verifiedWorkspaceLists : undefined
    // A cached selector entry and an absent membership row cannot establish
    // legacy access. Require the existing server-derived capability for this
    // site as well; only a verified owner may have no site_members row.
    const capability = permissions?.siteId === siteId ? permissions?.capabilities : null
    const legacyWorkspaceListsAllowed = loaded?.status === 'legacy' && capability?.select === true &&
      (capability.role === 'owner' || (!!role && capability.role === role))
    const legacyListAllowed = legacyWorkspaceListsAllowed && canAccessNavKey('chat')
    const status = loaded?.status === 'legacy' && current && permissions?.siteId === siteId && !capability
      ? permissions.capabilitiesPending ? 'loading' : 'unavailable'
      : read?.status ?? 'loading'
    const canDiscoverCanvas = (demoCanvas || (!!actor && !!siteId && current === siteId && loaded?.status === 'ready' && !loaded.locationRestricted)) && !isScreenBlocked(role, blockedScreens, 'canvases')
    return { canvasFeatures: canvas, canDiscoverCanvas, blockedScreens, isSiteAdmin, isReady: demo || (!!loaded && status !== 'loading'), canAccessNavKey, verifiedListScope, verifiedWorkspaceLists,
      screenScopeStatus: status, legacyWorkspaceListsAllowed, legacyListAllowed, retryScreenScope }
  }, [read, actor, siteId, current, permissions, retryScreenScope, verifiedWorkspaceLists])

  // The workspace outlives route pages. A fresh proof (including a recheck
  // granting the very same role) starts with an empty inbox.
  const cacheAllowed = !!value.verifiedListScope || (value.legacyListAllowed && !!current &&
    site?.sites?.some(row => row.id === current))
  const conversationListCache = useMemo(() => cacheAllowed && actor && siteId && read
    ? createConversationListCache(actor, siteId) : undefined, [cacheAllowed, actor, siteId, read])
  const projection = useMemo(() => ({ ...value, conversationListCache }), [value, conversationListCache])
  return (
    <ScreenAccessContext.Provider value={projection}>
      {children}
    </ScreenAccessContext.Provider>
  )
}

export function useOptionalScreenAccess() {
  return useContext(ScreenAccessContext)
}

export function useScreenAccess() {
  const context = useContext(ScreenAccessContext)
  if (!context) {
    throw new Error("useScreenAccess must be used within a ScreenAccessProvider")
  }
  return context
}
