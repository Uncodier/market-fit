import { useState } from "react"
import { Button } from "@/app/components/ui/button"
import { NativeSelect } from "@/app/components/ui/native-select"
import { SectionCard, SectionCardContent, SectionCardHeader } from "@/app/components/ui/section-card"
import { Switch } from "@/app/components/ui/switch"
import { TabsContent } from "@/app/components/ui/tabs"
import { useAgentTools, type AgentTool } from "./use-agent-tools"

type Props = { agentId: string; siteId: string; open: boolean; search: string }

function ToolRow({ tool, checked, saving, onChange }: {
  tool: AgentTool; checked: boolean; saving: boolean; onChange: (active: boolean) => void
}) {
  return <li className="flex items-start gap-3 p-4">
    <div className="min-w-0 flex-1 space-y-1 break-words">
      <h4 className="text-sm font-medium">{tool.label}</h4>
      <p className="text-xs text-muted-foreground">{tool.category} · <code>{tool.name}</code></p>
      <p className="text-sm text-muted-foreground">{tool.description}</p>
      {tool.memberOnly && <p className="text-xs font-medium">Private workspace chats only</p>}
      {tool.actions.length > 0 && <details className="pt-1 text-xs">
        <summary className="cursor-pointer font-medium">Actions ({tool.actions.length})</summary>
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {tool.actions.map(action => <li key={action} className="max-w-full rounded bg-muted px-2 py-1">
            <code>{action}</code>
          </li>)}
        </ul>
      </details>}
    </div>
    <Switch aria-label={`Toggle ${tool.label}`} checked={checked} disabled={saving} onCheckedChange={onChange} />
  </li>
}

export function EditorToolsTab({ agentId, siteId, open, search }: Props) {
  const { tools, edits, change, save, saving, loadFailed, saveFailed, retry } = useAgentTools(siteId, agentId, open)
  const [category, setCategory] = useState("")
  const [status, setStatus] = useState("")
  if (!open) return null
  const catalog = tools ?? []
  const categories = Array.from(new Set(catalog.map(tool => tool.category))).sort()
  const selectedCategory = categories.includes(category) ? category : ""
  const active = (tool: AgentTool) => edits.get(tool.name) ?? tool.active
  const activeCount = catalog.filter(active).length
  const query = search.trim().toLowerCase()
  const visible = catalog.filter(tool =>
    (!selectedCategory || selectedCategory === tool.category) && (!status || active(tool) === (status === "active")) &&
    (!query || [tool.name, tool.label, tool.description, tool.category, ...tool.actions]
      .some(field => field.toLowerCase().includes(query))))
  const bulkScope = selectedCategory || status || query ? "shown" : "all"

  return <TabsContent value="tools" className="min-w-0">
    <SectionCard>
      <SectionCardHeader title="Tools" description="Choose what this agent can use. Availability also depends on the channel and permissions." />
      <SectionCardContent>
        {loadFailed ? <div role="alert" className="flex items-center justify-between gap-3 text-sm">
          Could not load tools.
          <Button type="button" size="sm" variant="outline" onClick={retry}>Retry</Button>
        </div> : !tools ? <p role="status" aria-busy="true" className="text-sm">Loading tools...</p>
          : !tools.length ? <p className="text-sm text-muted-foreground">No tools available for this agent.</p>
          : <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div aria-live="polite" className="text-sm">
                {activeCount} active · {tools.length - activeCount} inactive
                {edits.size > 0 && <span className="text-muted-foreground"> · {edits.size} unsaved</span>}
              </div>
              <Button type="button" size="sm" disabled={saving || !edits.size} onClick={save}>
                {saving ? "Saving..." : "Save Tools"}
              </Button>
            </div>
            {saveFailed && <p role="alert" className="text-sm text-destructive">Could not save tools. Your changes are still here. Try again.</p>}
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1 basis-40">
                <NativeSelect aria-label="Tool category" value={selectedCategory} onChange={event => setCategory(event.target.value)}
                  className="border-input bg-background">
                  <option value="">All categories</option>
                  {categories.map(name => <option key={name} value={name}>{name}</option>)}
                </NativeSelect>
              </div>
              <NativeSelect aria-label="Tool status" value={status} onChange={event => setStatus(event.target.value)}
                className="border-input bg-background">
                <option value="">All statuses</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </NativeSelect>
              <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => change(visible, true)}
                  disabled={saving || visible.every(active)}>Enable {bulkScope}</Button>
                <Button type="button" variant="outline" size="sm" onClick={() => change(visible, false)}
                  disabled={saving || !visible.some(active)}>Disable {bulkScope}</Button>
              </div>
            </div>
            {visible.length ? <ul className="divide-y rounded-lg border">
              {visible.map(tool => <ToolRow key={tool.name} tool={tool} checked={active(tool)} saving={saving}
                onChange={enabled => change([tool], enabled)} />)}
            </ul> : <p className="text-sm text-muted-foreground">No tools match your filters.</p>}
          </>}
      </SectionCardContent>
    </SectionCard>
  </TabsContent>
}