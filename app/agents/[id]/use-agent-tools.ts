import { useEffect, useRef, useState } from "react"
import { z } from "zod"
import { useDetailViewLeaveGuard } from "@/app/hooks/use-detail-view-leave-guard"
import { apiClient } from "@/app/services/api-client-service"
import { INTERACTIVE_READ_TIMEOUT_MS } from "@/lib/http/interactive-read-policy"

const toolSchema = z.object({
  name: z.string().min(1), label: z.string(), description: z.string(), category: z.string(),
  actions: z.array(z.string()), active: z.boolean(), memberOnly: z.boolean(),
  adminOnly: z.boolean().optional(), ownerOnly: z.boolean().optional(),
})
export type AgentTool = z.infer<typeof toolSchema>
const managedSchema = z.object({ name: z.string().min(1), label: z.string(), managedBy: z.string().min(1) })
const catalogSchema = z.object({ tools: toolSchema.array(), managedTools: managedSchema.array().default([]) })
type Catalog = z.infer<typeof catalogSchema>
type Change = Pick<AgentTool, "name" | "active">

async function requestTools(endpoint: string, changes?: Change[]) {
  const result = changes
    ? await apiClient.patch<{ tools: AgentTool[] }>(endpoint, { changes }, { includeAuth: true, timeout: 15_000 })
    : await apiClient.get<{ tools: AgentTool[] }>(endpoint, {
      includeAuth: true, cache: "no-store", timeout: INTERACTIVE_READ_TIMEOUT_MS,
    })
  if (!result.success) throw new Error("Tool request failed")
  return catalogSchema.parse(result.data)
}

// The editor is keyed by site and agent. Keep requests alive on tab changes.
export function useAgentTools(siteId: string, agentId: string, open: boolean) {
  const endpoint = `/api/agents/${encodeURIComponent(agentId)}/tools?${new URLSearchParams({ site_id: siteId })}`
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [pending, setPending] = useState(new Map<string, boolean>())
  const [failed, setFailed] = useState(new Set<string>())
  const inFlight = useRef(new Set<string>())
  const mounted = useRef(false)
  useDetailViewLeaveGuard({ busy: pending.size > 0 })

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    if (!open || catalog || loadFailed) return
    let current = true
    requestTools(endpoint).then(data => {
      if (current) setCatalog(data)
    }).catch(() => {
      if (current) setLoadFailed(true)
    })
    return () => { current = false }
  }, [endpoint, open, catalog, loadFailed])

  async function toggle(name: string, active: boolean) {
    if (inFlight.current.has(name)) return
    inFlight.current.add(name)
    setPending(previous => new Map(previous).set(name, active))
    setFailed(previous => {
      const next = new Set(previous)
      next.delete(name)
      return next
    })
    try {
      const updated = await requestTools(endpoint, [{ name, active }])
      const confirmed = updated.tools.find(tool => tool.name === name)
      if (confirmed?.active !== active) throw new Error("Assignment not confirmed")
      // Each PATCH returns the whole catalog, possibly older than another card's response.
      if (mounted.current) setCatalog(previous => previous && ({ ...previous,
        tools: previous.tools.map(tool => tool.name === name ? confirmed : tool),
      }))
    } catch {
      if (mounted.current) setFailed(previous => new Set(previous).add(name))
    } finally {
      inFlight.current.delete(name)
      if (mounted.current) setPending(previous => {
        const next = new Map(previous)
        next.delete(name)
        return next
      })
    }
  }

  return { tools: catalog?.tools, managedTools: catalog?.managedTools, pending, failed, toggle, loadFailed, retry: () => setLoadFailed(false) }
}