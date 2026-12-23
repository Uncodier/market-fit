"use client"

import Link from "next/link"
import { useId, useRef, useState, type ReactNode } from "react"
import { toast } from "sonner"
import { useLocalization } from "@/app/context/LocalizationContext"
import { Button } from "@/app/components/ui/button"
import { Bot, Pencil, Repeat } from "@/app/components/ui/icons"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/app/components/ui/tooltip"
import styles from "./channel-footer.module.css"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/app/components/ui/dialog"
import { NativeSelect } from "@/app/components/ui/native-select"
import { servingChannelAgentId, useChannelAgentAssignments } from "./channel-agent-assignments-provider"
import { AgentLoadingRegion } from "@/app/components/agents/agent-loading-region"
import { ChannelAgentRowShape } from "@/app/components/agents/channel-skeletons"
import { ChannelActionsMenu } from "./channel-actions-menu"

type Props = { connectionId?: string; type?: string; label: string; profileAgentId?: string; children?: ReactNode }
type Model = NonNullable<ReturnType<typeof useChannelAgentAssignments>>

type MenuProps = Pick<Props, "connectionId" | "type" | "label"> & { onRemove?: () => void }

export function ChannelHeaderActions(props: MenuProps) {
  const model = useChannelAgentAssignments()
  const trigger = useRef<HTMLButtonElement>(null)
  if (!model || !props.type) return props.onRemove
    ? <ChannelActionsMenu label={props.label} trigger={trigger} canChange={false} onRemove={props.onRemove} />
    : null
  return <AgentRow {...props} model={model} menu />
}

export function ChannelAgentRow(props: Props) {
  const model = useChannelAgentAssignments()
  if (!model) return props.children ?? null
  return <div role="group" aria-label={props.label} className={styles.group}>
    <AgentRow {...props} model={model} />
  </div>
}

function AgentRow({ connectionId, type, label, profileAgentId, model, children, menu, onRemove }:
  Props & { model: Model; menu?: boolean; onRemove?: () => void }) {
  const { t } = useLocalization()
  const tx = (key: string) => t(`settings.channelAgent.${key}`)
  const { data } = model
  const loading = !data && !model.failed
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState("")
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<"conflict" | "saveError" | null>(null)
  const selectId = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const assignment = data?.assignments.find(item => item.connectionId === connectionId)
  const voice = type === "voice"
  const sms = type === "sms"
  const sameTransport = !data?.connections || data.connections.some(c => c.id === connectionId && c.type === type)
  const actualId = sameTransport ? servingChannelAgentId(data, connectionId, type) : null
  const actual = actualId ? data?.agents.find(agent => agent.id === actualId) : undefined
  const selected = assignment?.agentId ? data?.agents.find(agent => agent.id === assignment.agentId) : undefined
  const suggestedAgent = profileAgentId !== assignment?.agentId ? data?.agents.find(agent => agent.id === profileAgentId && agent.status === 'active') : undefined
  const currentRevision = assignment?.revision || 0
  const stale = open && currentRevision !== revision
  const persisted = !!connectionId && data?.connectionIds.includes(connectionId) && sameTransport
  const canChange = !!(data?.canManage && data.assignmentsAvailable !== false && persisted)
  const eligibleDraft = !draft || data?.agents.some(agent => agent.id === draft && agent.status === 'active')
  const name = (agent: NonNullable<typeof actual>) => `${agent.name || agent.role || agent.id}${agent.status !== "active" ? ` · ${tx("inactive")}` : ""}`
  const pending = !!assignment?.agentId && assignment.agentId !== actualId
  const showAssignment = pending || (!!profileAgentId && !!assignment?.agentId)
  const displayName = model.failed ? tx("failed") : !data ? t("common.loading")
    : sms ? tx("noReplies") : actual ? name(actual) : tx("unknown")
  const roleLabel = tx(voice ? "voice" : "serving")
  const siteDefault = !!actual && !voice && !sms
  const changeLabel = suggestedAgent ? t("settings.agentChannels.assignHere") : tx("change")
  const description = `${roleLabel}: ${displayName}${siteDefault ? ` · ${tx("default")}` : ""}`

  function reviewLatest() {
    setDraft(assignment?.agentId || "")
    setRevision(currentRevision)
    setError(null)
  }

  async function save() {
    if (!connectionId || busy || stale || !canChange || !eligibleDraft) return
    setBusy(true)
    setError(null)
    const result = await model.save({ connectionId, agentId: draft || null, expectedRevision: revision })
    setBusy(false)
    if (result !== "saved") { setError(result === "conflict" ? "conflict" : "saveError"); return }
    setOpen(false)
    toast.success(tx("saved"))
  }

  function changeOpen(next: boolean) {
    if (busy) return
    if (next) {
      if (!canChange) return
      reviewLatest()
      if (suggestedAgent) setDraft(suggestedAgent.id)
    }
    setOpen(next)
  }

  const dialog = (menu || profileAgentId) && <Dialog open={open} onOpenChange={changeOpen}>
    {profileAgentId && <Tooltip>
      <TooltipTrigger asChild>
        <DialogTrigger asChild><Button type="button" variant="ghost" size="sm" className={styles.action}
          aria-label={changeLabel} disabled={!canChange}>
          <Repeat size={16} strokeWidth={1.6} aria-hidden /><span className={styles.caption}>{changeLabel}</span>
        </Button></DialogTrigger>
      </TooltipTrigger>
      <TooltipContent>{changeLabel}</TooltipContent>
    </Tooltip>}
    <DialogContent size="sm" busy={busy} onCloseAutoFocus={event => {
      if (menu && trigger.current) { event.preventDefault(); trigger.current.focus() }
    }}>
      <DialogHeader>
        <DialogTitle>{t("settings.channelAgent.dialog", { channel: label })}</DialogTitle>
        <DialogDescription>{tx("notice")}</DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-2">
        <p className="text-sm text-muted-foreground">{description}</p>
        {profileAgentId && assignment?.agentId && <p className="text-sm text-muted-foreground">{tx("planned")}: {selected ? name(selected) : tx("unavailable")}</p>}
        <label htmlFor={selectId} className="text-sm font-medium">{tx("choice")}</label>
        <NativeSelect id={selectId} value={draft} disabled={busy || !canChange || stale}
          onChange={event => { setDraft(event.target.value); setError(null) }} className="bg-background text-foreground dark:border-input dark:bg-background">
          <option value="">{tx("default")}</option>
          {draft && !data?.agents.some(a => a.id === draft) && <option value={draft} disabled>{tx("unavailable")}</option>}
          {data?.agents.map(agent => <option key={agent.id} value={agent.id} disabled={agent.status !== "active"}>
            {name(agent)}{agent.role && agent.name !== agent.role ? ` — ${agent.role}` : ""}
          </option>)}
        </NativeSelect>
        {(error || stale) && <div role="alert" className="space-y-2 text-sm text-destructive">
          <p>{tx(stale || error === "conflict" ? "conflict" : "saveError")}</p>
          <Button variant="outline" type="button" size="sm" onClick={() => { if (!data) model.reload(); reviewLatest() }}>{t("common.retry")}</Button>
        </div>}
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>{t("common.cancel")}</Button>
        <Button type="button" variant="outline" data-permission="update" onClick={save} disabled={busy || !!error || stale || !canChange || !eligibleDraft || draft === (assignment?.agentId || "")}>
          {t(busy ? "common.saving" : "common.save")}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>

  if (menu) return <>
    <ChannelActionsMenu label={label} trigger={trigger} agentId={actual?.id} canChange={canChange}
      onChange={() => changeOpen(true)} onRemove={onRemove} />
    {dialog}
  </>

  return <TooltipProvider delayDuration={250}><div className={styles.row} data-failed={model.failed || undefined}>
    {loading ? (
      <AgentLoadingRegion><ChannelAgentRowShape profile={!!profileAgentId} compact /></AgentLoadingRegion>
    ) : <div className="flex min-w-0 items-center gap-2 text-sm" title={description}>
      <Bot size={18} strokeWidth={1.6} aria-hidden className="text-muted-foreground" />
      <div className="min-w-0">
        <span className="sr-only">{roleLabel}: </span>
        <span className={actual ? "block truncate font-medium" : "block text-xs text-muted-foreground [overflow-wrap:anywhere]"}>{displayName}</span>
        {siteDefault && <span className={styles.defaultLabel}>{tx("default")}</span>}
      </div>
    </div>}
    <div className={styles.actions}>
      {model.failed && <Button type="button" variant="ghost" size="sm" onClick={model.reload}>{t("common.retry")}</Button>}
      {!loading && dialog}
      {children}
    </div>
    {!loading && (showAssignment || data?.assignmentsAvailable === false || (data && !persisted)) && (
      <div className="col-span-full min-w-0 text-xs leading-5 text-muted-foreground [overflow-wrap:anywhere]">
        {showAssignment && <p>
          {tx("planned")}: {selected && !profileAgentId ? (
            <Link href={`/agents/${selected.id}`} prefetch={false} aria-label={tx("editSaved")} title={tx("editSaved")}
              className="inline-flex max-w-full items-center gap-1 rounded align-middle font-medium text-foreground underline decoration-muted-foreground/50 underline-offset-2 hover:decoration-current focus-visible:outline-ring">
              <span className="min-w-0">{name(selected)}</span><Pencil size={12} strokeWidth={1.6} aria-hidden />
            </Link>
          ) : <span className="font-medium text-foreground">{selected ? name(selected) : tx("unavailable")}</span>}
          {pending && <> · {tx("pending")}</>}
        </p>}
        {data?.assignmentsAvailable === false && <p>{tx("migration")}</p>}
        {data && !persisted && <p>{tx("draft")}</p>}
      </div>
    )}
  </div></TooltipProvider>
}