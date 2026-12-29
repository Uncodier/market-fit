import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { z } from "zod"
import { useDetailViewLeaveGuard } from "@/app/hooks/use-detail-view-leave-guard"
import { apiClient } from "@/app/services/api-client-service"
import { INTERACTIVE_READ_TIMEOUT_MS } from "@/lib/http/interactive-read-policy"

const toolSchema = z.object({
  name: z.string().min(1), label: z.string(), description: z.string(), category: z.string(),
  actions: z.array(z.string()), active: z.boolean(), memberOnly: z.boolean(),
})
export type AgentTool = z.infer<typeof toolSchema>
type Change = Pick<AgentTool, "name" | "active">

async function requestTools(endpoint: string, changes?: Change[]) {
  const result = changes
    ? await apiClient.patch<{ tools: AgentTool[] }>(endpoint, { changes }, { includeAuth: true })
    : await apiClient.get<{ tools: AgentTool[] }>(endpoint, {
      includeAuth: true, cache: "no-store", timeout: INTERACTIVE_READ_TIMEOUT_MS,
    })
  if (!result.success) throw new Error("Tool request failed")
  return toolSchema.array().parse(result.data?.tools)
}

// The editor is keyed by site and agent. Keep this state outside the tab panel
// so changing tabs never discards edits or interrupts an independent save.
export function useAgentTools(siteId: string, agentId: string, open: boolean) {
  const endpoint = `/api/agents/${encodeURIComponent(agentId)}/tools?${new URLSearchParams({ site_id: siteId })}`
  const [tools, setTools] = useState<AgentTool[] | null>(null)
  const [edits, setEdits] = useState(new Map<string, boolean>())
  const [loadFailed, setLoadFailed] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const mounted = useRef(false)
  useDetailViewLeaveGuard({ busy: saving, dirty: edits.size > 0 })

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

  function change(items: AgentTool[], active: boolean) {
    setSaveFailed(false)
    setEdits(previous => {
      const next = new Map(previous)
      for (const tool of items) {
        if (active === tool.active) next.delete(tool.name)
        else next.set(tool.name, active)
      }
      return next
    })
  }

  async function save() {
    if (saving || !edits.size) return
    setSaving(true)
    setSaveFailed(false)
    try {
      const changes = Array.from(edits, ([name, active]) => ({ name, active }))
      const updated = await requestTools(endpoint, changes)
      if (!mounted.current) return
      setTools(updated)
      setEdits(new Map())
      toast.success("Tools saved successfully")
    } catch {
      if (mounted.current) setSaveFailed(true)
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  return { tools, edits, change, save, saving, loadFailed, saveFailed, retry: () => setLoadFailed(false) }
}