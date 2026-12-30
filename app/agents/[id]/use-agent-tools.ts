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
type Change = Pick<AgentTool, "name" | "active">

async function requestTools(endpoint: string, changes?: Change[]) {
  const result = changes
    ? await apiClient.patch<{ tools: AgentTool[] }>(endpoint, { changes }, { includeAuth: true, timeout: 15_000 })
    : await apiClient.get<{ tools: AgentTool[] }>(endpoint, {
      includeAuth: true, cache: "no-store", timeout: INTERACTIVE_READ_TIMEOUT_MS,
    })
  if (!result.success) throw new Error("Tool request failed")
  return toolSchema.array().parse(result.data?.tools)
}

// The editor is keyed by site and agent. Keep requests alive on tab changes.
export function useAgentTools(siteId: string, agentId: string, open: boolean) {
  const endpoint = `/api/agents/${encodeURIComponent(agentId)}/tools?${new URLSearchParams({ site_id: siteId })}`
  const [tools, setTools] = useState<AgentTool[] | null>(null)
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
    if (!open || tools || loadFailed) return
    let current = true
    requestTools(endpoint).then(data => {
      if (current) setTools(data)
    }).catch(() => {
      if (current) setLoadFailed(true)
    })
    return () => { current = false }
  }, [endpoint, open, tools, loadFailed])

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
      const confirmed = updated.find(tool => tool.name === name)
      if (confirmed?.active !== active) throw new Error("Assignment not confirmed")
      // Each PATCH returns the whole catalog, possibly older than another card's response.
      if (mounted.current) setTools(previous => previous?.map(tool => tool.name === name ? confirmed : tool) ?? null)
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

  return { tools, pending, failed, toggle, loadFailed, retry: () => setLoadFailed(false) }
}