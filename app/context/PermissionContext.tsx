"use client"

import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react"
import { createClient } from "@/lib/supabase/client"
import { useOptionalSite } from "@/app/context/SiteContext"
import {
  commandAllowed,
  capabilitiesFromRole,
  parseCapabilities,
  setPermissionStore,
} from "@/lib/permissions/capabilities"
import type { PermissionCommand, SiteCapabilities } from "@/lib/permissions/types"
import { useLocationPermissionRevision } from '@/app/hooks/use-location-permission-revision'
import { useWorkspaceAccessSnapshot } from './WorkspaceAccessSnapshot'

type PermissionContextValue = {
  siteId: string | null
  capabilities: SiteCapabilities | null
  capabilitiesPending?: boolean
  verificationIssue?: 'checking' | 'unavailable'
  can: (command: PermissionCommand) => boolean
  isViewOnly: boolean
}

const PermissionContext = createContext<PermissionContextValue | null>(null)

async function fetchCapabilities(siteId: string, signal: AbortSignal): Promise<SiteCapabilities | null> {
  try {
    const supabase = createClient()
    const { data, error } = await supabase.rpc("get_my_site_capabilities", {
      p_site_id: siteId,
    }).abortSignal(signal)
    if (error) return null
    return parseCapabilities(data)
  } catch {
    return null
  }
}

export function PermissionProvider({ children }: { children: ReactNode }) {
  const site = useOptionalSite()
  const siteId = site?.currentSite?.id ?? null
  useLocationPermissionRevision(siteId)
  const snapshot = useWorkspaceAccessSnapshot()
  const legacy = !snapshot || siteId?.startsWith('demo-') || (snapshot.siteId === siteId && snapshot.read?.status === 'legacy')
  const source = useMemo(() => ({ siteId, legacy: !!legacy, read: snapshot?.read }), [siteId, legacy, snapshot?.read])
  const [loaded, setLoaded] = useState<{ source: object; capabilities: SiteCapabilities | null } | null>(null)
  const confirmed = snapshot?.siteId === siteId && snapshot?.read?.status === 'ready' ? snapshot.read : null
  const capabilities = useMemo(() => source.legacy ? (loaded?.source === source ? loaded.capabilities : null)
    : capabilitiesFromRole(confirmed?.role ?? null), [confirmed, source, loaded])

  useEffect(() => {
    if (!source.siteId || !source.legacy) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      controller.abort()
      setLoaded({ source, capabilities: null })
    }, 8_000)
    void fetchCapabilities(source.siteId, controller.signal).then((next) => {
      if (controller.signal.aborted) return
      clearTimeout(timer)
      setLoaded({ source, capabilities: next })
    })
    return () => { clearTimeout(timer); controller.abort() }
  }, [source])
  const matches = !!snapshot?.actor && snapshot.siteId === siteId
  const verificationIssue = siteId && !source.legacy && (!matches || !snapshot?.read) ? 'checking'
    : matches && snapshot?.read?.status === 'unavailable' ? 'unavailable' : undefined
  const retryCheck = matches && snapshot?.read ? snapshot.retry : undefined
  // Commit the mutation guard's view before interactive children can use it.
  useLayoutEffect(() => {
    setPermissionStore({ siteId, capabilities, loaded: !siteId || !!capabilities, verificationIssue, retryCheck })
    return () => setPermissionStore({ siteId: null, capabilities: null, loaded: false })
  }, [siteId, capabilities, verificationIssue, retryCheck])

  const capabilitiesPending = verificationIssue === 'checking' || (!!siteId && source.legacy && loaded?.source !== source)
  const value = useMemo<PermissionContextValue>(() => {
    const can = (command: PermissionCommand) => {
      if (!siteId || !capabilities) return true
      return commandAllowed(capabilities, command)
    }
    return {
      siteId,
      capabilities,
      capabilitiesPending,
      verificationIssue,
      can,
      isViewOnly: !!siteId && capabilities?.select === true && !capabilities.insert && !capabilities.update,
    }
  }, [siteId, capabilities, capabilitiesPending, verificationIssue])

  return (
    <PermissionContext.Provider value={value}>
      {children}
    </PermissionContext.Provider>
  )
}

export function useOptionalPermissions() {
  return useContext(PermissionContext)
}

export function usePermissions() {
  const context = useContext(PermissionContext)
  if (!context) {
    throw new Error("usePermissions must be used within a PermissionProvider")
  }
  return context
}
