import { useMemo, useState } from "react"
import { SkillsSearch } from "@/app/components/settings/SkillsSearch"
import { SkillsLoading } from "@/app/components/settings/skills-loading"
import { Button } from "@/app/components/ui/button"
import { EmptyCard } from "@/app/components/ui/empty-card"
import { BookOpen, Search } from "@/app/components/ui/icons"
import { QuickNav } from "@/app/components/ui/quick-nav"
import { SectionCard, SectionCardContent, SectionCardFooter, SectionCardHeader } from "@/app/components/ui/section-card"
import { Switch } from "@/app/components/ui/switch"
import { TabsContent } from "@/app/components/ui/tabs"
import { useAgentTools, type AgentTool } from "./use-agent-tools"

type Props = { agentId: string; siteId: string; open: boolean; searchTarget: HTMLElement | null }
const categoryLabels: Record<string, string> = { crm: "CRM", hr: "HR", ui: "UI", infra: "Infrastructure" }
const cardId = (tool: AgentTool) => `agent-tool-${tool.name}`

function groupTools(tools: AgentTool[], search: string) {
  const query = search.trim().toLowerCase()
  const groups = new Map<string, AgentTool[]>()
  for (const tool of tools) {
    const category = categoryLabels[tool.category] ?? tool.category.replace(/^./, char => char.toUpperCase())
    if (query && ![tool.label, tool.name, tool.description, category, ...tool.actions]
      .some(value => value.toLowerCase().includes(query))) continue
    const entries = groups.get(category) ?? []
    entries.push(tool)
    groups.set(category, entries)
  }
  return Array.from(groups, ([title, entries]) => ({ id: `agent-tools-${entries[0].category}`, title, entries }))
    .sort((a, b) => a.title.localeCompare(b.title))
}

function ToolCard({ tool, pending, failed, expanded, onExpand, onToggle }: {
  tool: AgentTool; pending?: boolean; failed: boolean; expanded: boolean
  onExpand: () => void; onToggle: (name: string, active: boolean) => void
}) {
  const saving = pending !== undefined
  const active = pending ?? tool.active
  const description = tool.description.trim() || tool.name
  const summary = description.length > 220 ? `${description.slice(0, 215).replace(/\s+\S*$/, "")}…` : description
  const access = tool.ownerOnly ? "Site owner required" : tool.adminOnly ? "Admin required" : null

  return <SectionCard id={cardId(tool)} className="scroll-mt-36 break-words" role="article" aria-label={tool.label}>
    <SectionCardHeader title={tool.label} description={summary} />
    {expanded && <SectionCardContent>
      <pre className="max-h-[500px] overflow-auto whitespace-pre-wrap rounded-lg border bg-muted/30 p-4 font-mono text-xs text-muted-foreground">
        {[tool.name, description, tool.actions.length ? `Actions: ${tool.actions.join(", ")}` : null].filter(Boolean).join("\n\n")}
      </pre>
    </SectionCardContent>}
    <SectionCardFooter className="flex-wrap justify-between">
      <Button type="button" variant="outline" aria-expanded={expanded} onClick={onExpand}>
        {expanded ? "Hide details" : "View details"}
      </Button>
      <div className="ml-auto flex flex-wrap items-center justify-end gap-2 text-sm">
        {tool.memberOnly && <span className="text-xs text-muted-foreground">
          Private workspace chats only{access && ` · ${access}`}
        </span>}
        <span aria-live="polite">{saving ? "Saving…" : active ? "On" : "Off"}</span>
        <Switch aria-label={`Toggle ${tool.label}`} checked={active} disabled={saving}
          onCheckedChange={checked => onToggle(tool.name, checked)} />
      </div>
      {failed && <p role="alert" className="w-full text-sm text-destructive">
        Could not confirm the change to {tool.label}. Toggle again to retry or reload to check its status.
      </p>}
    </SectionCardFooter>
  </SectionCard>
}

export function EditorToolsTab({ agentId, siteId, open, searchTarget }: Props) {
  const state = useAgentTools(siteId, agentId, open)
  // Keep saves alive across tabs but start each visit with an unfiltered inventory.
  return open ? <ToolInventory state={state} searchTarget={searchTarget} /> : null
}

function ToolInventory({ state, searchTarget }: Pick<Props, "searchTarget"> & { state: ReturnType<typeof useAgentTools> }) {
  const { tools, managedTools, pending, failed, toggle, loadFailed, retry } = state
  const [query, setQuery] = useState("")
  const [expanded, setExpanded] = useState<string | null>(null)
  const groups = useMemo(() => groupTools(tools ?? [], query), [tools, query])
  const managed = useMemo(() => {
    const search = query.trim().toLowerCase()
    return (managedTools ?? []).filter(tool => [tool.label, tool.name, tool.managedBy]
      .some(value => value.toLowerCase().includes(search)))
  }, [managedTools, query])
  const sections = useMemo(() => [
    { id: "current-tools", title: "Current tools" },
    ...groups.map(({ id, title, entries }) => ({ id, title,
      children: entries.map(tool => ({ id: cardId(tool), title: tool.label })),
    })),
    ...(managed.length ? [{ id: "managed-tools", title: "Managed elsewhere" }] : []),
  ], [groups, managed])
  const count = groups.reduce((sum, group) => sum + group.entries.length, managed.length)
  const total = (tools?.length ?? 0) + (managedTools?.length ?? 0)
  const active = tools?.filter(tool => pending.get(tool.name) ?? tool.active).length ?? 0

  return <div className="py-8 pb-16">
    <div className="mx-auto flex max-w-[1200px] justify-center gap-8">
      <div className="max-w-[880px] min-w-0 flex-1 px-4 md:px-16">
        <TabsContent value="tools" className="space-y-6">
          <section id="current-tools" aria-label="Current agent tools" className="space-y-4">
            <div>
              <h2 className="text-2xl font-semibold">Current tools</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Choose which Makinari tools this agent can use. Changes save automatically.
              </p>
            </div>
            <SkillsSearch target={searchTarget} label="Search tools" value={query} onChange={setQuery} disabled={!tools} />
            {loadFailed ? <div role="alert" className="flex items-center gap-3 text-sm text-destructive">
              Could not load tools. <Button type="button" variant="outline" onClick={retry}>Retry</Button>
            </div> : !tools ? <SkillsLoading kind="system" label="Loading tools" /> : <>
              <p role="status" className="text-sm text-muted-foreground">
                {query.trim() ? `${count} of ` : ""}{total} {total === 1 ? "tool" : "tools"} · {active} active
                {!!managedTools?.length && ` · ${tools.length} configurable · ${managedTools.length} managed elsewhere`}
              </p>
              {groups.map(group => <div key={group.id} id={group.id} className="scroll-mt-36 space-y-4">
                <h3 className="text-lg font-semibold">{group.title}</h3>
                {group.entries.map(tool => <ToolCard key={tool.name} tool={tool} pending={pending.get(tool.name)}
                  failed={failed.has(tool.name)} expanded={expanded === tool.name} onToggle={toggle}
                  onExpand={() => setExpanded(current => current === tool.name ? null : tool.name)} />)}
              </div>)}
              {!!managed.length && <section id="managed-tools" className="scroll-mt-36 space-y-2" aria-label="Managed elsewhere">
                <h3 className="text-lg font-semibold">Managed elsewhere</h3>
                <p className="text-sm text-muted-foreground">These tools depend on the workspace, channel or session. They cannot be enabled here.</p>
                <ul className="divide-y rounded-lg border">
                  {managed.map(tool => <li key={tool.name} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                    <div className="min-w-0 break-words">{tool.label}<code className="block text-xs text-muted-foreground">{tool.name}</code></div>
                    <span className="text-muted-foreground">{tool.managedBy}</span>
                  </li>)}
                </ul>
              </section>}
              {!count && (total
                ? <EmptyCard icon={<Search />} title="No tools match your search" description="Try a different tool name, category or action." />
                : <EmptyCard icon={<BookOpen />} title="No tools available for this agent." description="Tools will appear here when available." />)}
            </>}
          </section>
        </TabsContent>
      </div>
      <QuickNav sections={sections} />
    </div>
  </div>
}