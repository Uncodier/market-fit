"use client"

import { useMemo, useState } from "react"
import { toast } from "sonner"
import type { InstanceNode } from "@/app/types/instance-nodes"
import { Button } from "@/app/components/ui/button"
import { Switch } from "@/app/components/ui/switch"
import { Check, Copy, PlayCircle, Plus, X } from "@/app/components/ui/icons"
import { LoadingSkeleton } from "@/app/components/ui/loading-skeleton"
import { ImprentaAutoResizeTextarea } from "@/app/components/agents/imprenta-auto-resize-textarea"
import { apiClient } from "@/app/services/api-client-service"
import {
  DEFAULT_PLAN_TYPE,
  PLAN_TYPE_OPTIONS,
  TRIGGER_KIND_OPTIONS,
  WF_FIELD_CLASS,
  WF_TEXTAREA_CLASS,
  type WorkflowTriggerConfig,
  type WorkflowTriggerKind,
} from "./types"
import { WorkflowCronFields } from "./workflow-cron-fields"
import { WorkflowSearchSelect } from "./workflow-search-select"
import { WorkflowChannelMessageFields } from "./workflow-channel-message-fields"
import {
  getWorkflowTableOperations,
  isPurchasingWorkflowTable,
  normalizeWorkflowTableOperations,
  WORKFLOW_TABLE_OPERATIONS,
  WORKFLOW_TABLE_OPTIONS,
} from "./workflow-table-options"

function stopInteract(event: React.SyntheticEvent) {
  event.stopPropagation()
}

function webhookCallUrl(node: InstanceNode) {
  const base = (
    process.env.NEXT_PUBLIC_API_SERVER_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    (typeof window !== "undefined" ? window.location.origin : "")
  ).replace(/\/$/, "")
  const params = new URLSearchParams({
    site_id: node.site_id,
    instance_id: node.instance_id,
    trigger_id: node.id,
  })
  return `${base}/api/workflows/triggers/dispatch?${params}`
}

export function WorkflowTriggerTableEvents({
  trigger,
  onPersist,
}: {
  trigger: WorkflowTriggerConfig
  onPersist: (patch: Record<string, unknown>) => Promise<unknown>
}) {
  const events =
    trigger.db_events ||
    (trigger.table
      ? [
          {
            table: trigger.table,
            op: (Array.isArray(trigger.op) ? trigger.op : trigger.op ? [trigger.op] : ["insert"]) as (
              | "insert"
              | "update"
              | "delete"
            )[],
          },
        ]
      : [])

  const addEvent = (table = "leads") => {
    void onPersist({ trigger: { ...trigger, db_events: [...events, { table, op: ["insert"] }] } })
  }

  const updateAt = (index: number, patch: Partial<{ table: string; op: ("insert" | "update" | "delete")[] }>) => {
    const newEvents = events.map((ev, i) => (i === index ? { ...ev, ...patch } : ev))
    void onPersist({ trigger: { ...trigger, db_events: newEvents } })
  }

  const removeAt = (index: number) => {
    const newEvents = events.filter((_, i) => i !== index)
    void onPersist({ trigger: { ...trigger, db_events: newEvents } })
  }

  return (
    <div className="flex flex-col gap-2 bg-background/30 rounded-xl p-2 border border-border/40">
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-medium pl-1">Table Events</p>
        <div className="flex flex-wrap justify-end gap-1">
          <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-[10px]" onClick={() => addEvent("procurement_requests")}>
            <Plus className="h-2.5 w-2.5 mr-1" />
            Add Purchasing Event
          </Button>
          <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-[10px]" onClick={() => addEvent()}>
            <Plus className="h-2.5 w-2.5 mr-1" />
            Add Event
          </Button>
        </div>
      </div>

      <p className="text-[10px] text-muted-foreground pl-1">
        Search workspace or purchasing tables by name. Select the changes that should start this workflow.
      </p>
      {events.some(event => isPurchasingWorkflowTable(event.table)) && (
        <p role="status" className="text-[10px] text-muted-foreground pl-1">
          Purchasing workflows respect approval policies. Database webhook setup is required; sealed proposal contents are not enabled by these triggers.
        </p>
      )}

      {events.length === 0 ? (
        <p className="text-[10px] text-muted-foreground py-1 pl-1">No tables selected</p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {events.map((ev, index) => (
            <div
              key={index}
              className="flex flex-col gap-1.5 p-1.5 bg-background/70 border border-border/60 rounded-xl relative group"
            >
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="absolute top-1 right-1 h-5 w-5 p-0 shrink-0 text-muted-foreground hover:text-destructive opacity-0 group-hover:opacity-100 transition-opacity z-10 bg-background/80"
                onClick={() => removeAt(index)}
                aria-label={`Remove table event ${index + 1}`}
              >
                <X className="h-3 w-3" />
              </Button>

              <div className="pr-5">
                <WorkflowSearchSelect
                  options={WORKFLOW_TABLE_OPTIONS}
                  value={ev.table}
                  placeholder="Table"
                  label={`Table for event ${index + 1}`}
                  allowCreate={false}
                  onChange={(table) => updateAt(index, { table, op: normalizeWorkflowTableOperations(table, ev.op) })}
                />
              </div>

              <div className="flex items-center gap-1">
                {WORKFLOW_TABLE_OPERATIONS.map((op) => {
                  const isActive = ev.op.includes(op)
                  const isSupported = getWorkflowTableOperations(ev.table).includes(op)
                  return (
                    <Button
                      key={op}
                      type="button"
                      variant={isActive ? "outline" : "ghost"}
                      aria-pressed={isActive}
                      disabled={!isSupported}
                      title={!isSupported ? `${op} events are not available for ${ev.table}` : undefined}
                      size="sm"
                      className={`flex-1 h-6 text-[10px] rounded-lg ${
                        isActive
                          ? "bg-background shadow-sm border-white/10"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                      onClick={() => {
                        if (!isSupported) return
                        const newOps = isActive ? ev.op.filter((o) => o !== op) : [...ev.op, op]
                        updateAt(index, { op: normalizeWorkflowTableOperations(ev.table, newOps) })
                      }}
                    >
                      {op}
                    </Button>
                  )
                })}
              </div>
              {ev.op.some(op => !getWorkflowTableOperations(ev.table).includes(op)) && (
                <div role="alert" className="text-[10px] text-amber-700 dark:text-amber-300">
                  Saved configuration includes unavailable events for {ev.table}: {ev.op.filter(op => !getWorkflowTableOperations(ev.table).includes(op)).join(", ")}. These events cannot fire. Select a supported table or repair the operations.
                  {getWorkflowTableOperations(ev.table).length > 0 && (
                    <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-[10px]"
                      onClick={() => updateAt(index, { op: normalizeWorkflowTableOperations(ev.table, ev.op) })}>
                      Repair operations
                    </Button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function WorkflowTriggerBody({
  node,
  trigger,
  enabled,
  hasExecutableStep,
  hasUnsupportedChannelStep = false,
  overlappingTriggers = 0,
  onPersist,
  onKindsChange,
}: {
  node: InstanceNode
  trigger: WorkflowTriggerConfig
  enabled: boolean
  hasExecutableStep: boolean
  hasUnsupportedChannelStep?: boolean
  overlappingTriggers?: number
  onPersist: (patch: Record<string, unknown>) => Promise<unknown>
  onKindsChange: (kinds: WorkflowTriggerKind[]) => void
}) {
  const [testing, setTesting] = useState(false)
  const [copied, setCopied] = useState(false)
  const [sampleMessage, setSampleMessage] = useState("Example customer message")
  const webhookUrl = useMemo(() => webhookCallUrl(node), [node])
  const planType = trigger.plan_type || DEFAULT_PLAN_TYPE
  const activeKinds = trigger.active_kinds || (trigger.kind ? [trigger.kind] : ["manual"])
  const currentKind = activeKinds[0] || "manual"

  const runTest = async () => {
    setTesting(true)
    try {
      if (currentKind === "channel_message") {
        throw new Error("Channel message tests are temporarily unavailable while bounded Temporal execution is enabled.")
      }
      const response = await apiClient.post(`/api/workflows/${node.instance_id}/test`, {
        payload: { source: currentKind, trigger_id: node.id },
      })
      if (!response.success) throw new Error(response.error?.message || "Test failed")
      if (response.status === 202 && response.data?.status === "accepted" && typeof response.data.run_plan_id === "string") {
        toast.info("Test run accepted. Check the run for its result.")
      } else if (response.status === 200 && response.data?.status === "completed") {
        toast.success("Test run completed.") // Compatibility with the synchronous API.
      } else {
        throw new Error("Test status is unconfirmed. Check the run before submitting again.")
      }
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : "Workflow test failed")
    } finally {
      setTesting(false)
    }
  }

  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(webhookUrl)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error("Could not copy URL")
    }
  }

  return (
    <div
      className="flex flex-col gap-3"
      onPointerDown={stopInteract}
      onClick={stopInteract}
      onKeyDown={stopInteract}
    >
      <div className="flex items-center bg-muted/50 p-1 rounded-2xl gap-1">
        {TRIGGER_KIND_OPTIONS.map(({ kind, label }) => {
          const isActive = currentKind === kind
          return (
            <Button
              key={kind}
              type="button"
              variant={isActive ? "outline" : "ghost"}
              size="sm"
              className={`min-w-0 flex-1 h-7 px-2 text-[11px] whitespace-nowrap rounded-full font-medium ${
                isActive
                  ? "bg-background shadow-sm border-white/10"
                  : "text-muted-foreground hover:text-foreground"
              }`}
              onClick={() => {
                onKindsChange([kind])
              }}
            >
              {label}
            </Button>
          )
        })}
      </div>

      <div className="rounded-2xl bg-muted/30 p-3 flex flex-col gap-3">
        <div className="flex flex-col gap-2">
          <input
            className={`w-full ${WF_FIELD_CLASS}`}
            placeholder="Workflow Name (e.g. Lead processing)"
            defaultValue={trigger.name || ""}
            key={`${node.id}-name`}
            onBlur={(event) => void onPersist({ trigger: { ...trigger, name: event.target.value } })}
          />
          <ImprentaAutoResizeTextarea
            className={WF_TEXTAREA_CLASS}
            placeholder="Description..."
            defaultValue={trigger.description || ""}
            key={`${node.id}-desc`}
            onBlur={(event) => void onPersist({ trigger: { ...trigger, description: event.target.value } })}
          />
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium">Plan type</span>
            <WorkflowSearchSelect
              options={PLAN_TYPE_OPTIONS}
              value={planType}
              placeholder="Plan type"
              allowCreate={false}
              onChange={(next) =>
                void onPersist({
                  trigger: { ...trigger, plan_type: next as typeof planType },
                })
              }
            />
          </label>
        </div>

        {currentKind === "webhook" && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium">Webhook URL</span>
              <Button type="button" variant="ghost" size="sm" className="h-7 px-2" onClick={() => void copyUrl()}>
                {copied ? <Check className="h-3.5 w-3.5 mr-1" /> : <Copy className="h-3.5 w-3.5 mr-1" />}
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
            <code className="block min-h-9 text-[10px] leading-relaxed text-muted-foreground break-all bg-background/70 border border-border/60 rounded-3xl px-3 py-2">
              POST {webhookUrl}
            </code>
          </div>
        )}

        {currentKind === "cron" && <WorkflowCronFields trigger={trigger} onPersist={onPersist} />}

        {currentKind === "db_event" && <WorkflowTriggerTableEvents trigger={trigger} onPersist={onPersist} />}

        {currentKind === "channel_message" && (
          <>
            <WorkflowChannelMessageFields trigger={trigger} onPersist={onPersist} />
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-medium">Sample customer message (test only)</span>
              <ImprentaAutoResizeTextarea
                value={sampleMessage}
                onChange={(event) => setSampleMessage(event.target.value)}
                className={WF_TEXTAREA_CLASS}
                maxLength={2000}
              />
            </label>
          </>
        )}

        {currentKind === "channel_message" && overlappingTriggers > 0 && (
          <p role="status" className="text-[11px] text-amber-700 dark:text-amber-300">
            {overlappingTriggers} other active trigger{overlappingTriggers === 1 ? "" : "s"} may run for the same channel. Results are ordered by priority before Customer Support replies.
          </p>
        )}

        {currentKind === "channel_message" && !hasExecutableStep && (
          <p role="alert" className="text-[11px] text-amber-700 dark:text-amber-300">
            Add a workflow step before activating this trigger.
          </p>
        )}

        {currentKind === "channel_message" && hasUnsupportedChannelStep && (
          <p role="alert" className="text-[11px] text-amber-700 dark:text-amber-300">
            Channel message workflows cannot run sandbox or browser steps. Use text-only steps before activating this trigger.
          </p>
        )}

        <div className="flex items-center justify-between gap-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 rounded-full"
            disabled={testing || currentKind === "channel_message"}
            title={currentKind === "channel_message" ? "Channel message tests require the bounded Temporal runner; test by sending a message through the channel." : undefined}
            onClick={() => void runTest()}
          >
            {testing ? (
              <LoadingSkeleton variant="button" size="sm" />
            ) : (
              <>
                <PlayCircle className="h-3.5 w-3.5 mr-1.5" />
                Test
              </>
            )}
          </Button>
          <label className="flex items-center gap-2">
            <span className="text-[11px] font-medium">Active</span>
            <Switch
              checked={enabled}
              disabled={currentKind === "channel_message" && (!hasExecutableStep || hasUnsupportedChannelStep) && !enabled}
              onCheckedChange={(checked) => void onPersist({ enabled: checked })}
            />
          </label>
        </div>
      </div>
    </div>
  )
}
