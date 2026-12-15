"use client"

import Link from "next/link"
import { useId, useState, type ReactElement } from "react"
import { Button } from "@/app/components/ui/button"
import { Plus } from "@/app/components/ui/icons"
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from "@/app/components/ui/popover"
import { SelectorListSkeleton } from "@/app/components/ui/selector-list-skeleton"
import { isRobotConnectorId } from "@/lib/navigation/robot-connector-hint"
import { ConnectorLogo, connectorToolkitLogo } from "./connector-logo"
import { scopedConnectorPath } from "./connector-request"
import { connectionsSchema, isUsableConnector } from "./types"
import { useConnectorResource } from "./use-connector-resource"

export function useConnectorPickerAccounts(siteId: string | undefined, visibility: "usable" | "visible") {
  const { data, error, reload } = useConnectorResource(siteId ? scopedConnectorPath("connections", siteId) : null, connectionsSchema)
  const accounts = data?.items.filter(account => isRobotConnectorId(account.id) &&
    (visibility === "visible" || isUsableConnector(account)))
  return { accounts, error, reload }
}

type PickerProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  trigger: ReactElement
  align?: "start" | "end"
  description: string
  unavailableMessage?: string
  emptyMessage: string
  resource: ReturnType<typeof useConnectorPickerAccounts>
  selectedId?: string | null
  onSelect: (id: string) => void
  onClear?: () => void
  disabled?: boolean
}

export function ConnectorAccountPicker({ open, onOpenChange, trigger, align = "start", description,
  unavailableMessage, emptyMessage, resource, selectedId, onSelect, onClear, disabled }: PickerProps) {
  return <Popover open={open} onOpenChange={onOpenChange}>
    <PopoverTrigger asChild>{trigger}</PopoverTrigger>
    <PopoverContent side="top" align={align} aria-label="Connector selection">
      <p className="mb-2 text-xs text-muted-foreground">{description}</p>
      <fieldset disabled={disabled} className="min-w-0 space-y-2">
        <legend className="sr-only">Connector account</legend>
        {onClear && <Button type="button" variant="ghost" size="sm" onClick={onClear}>
          Clear connector selection
        </Button>}
        {unavailableMessage ? <p className="text-sm text-muted-foreground">{unavailableMessage}</p>
          : <ConnectorOptions resource={resource} emptyMessage={emptyMessage} selectedId={selectedId} onSelect={onSelect} />}
      </fieldset>
      <div className="mt-3 border-t pt-2">
        <PopoverClose asChild>
          <Link href="/connectors" className="flex items-center gap-2 rounded-md px-2 py-2 text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Plus className="h-4 w-4" /> Add New Connector
          </Link>
        </PopoverClose>
      </div>
    </PopoverContent>
  </Popover>
}

function ConnectorOptions({ resource: { accounts, error, reload }, emptyMessage, selectedId, onSelect }:
  Pick<PickerProps, "resource" | "emptyMessage" | "selectedId" | "onSelect">) {
  const group = useId()
  const [search, setSearch] = useState("")
  if (error) return <div role="alert" className="text-sm">
    <p>Could not load connectors.</p><Button type="button" variant="outline" size="sm" onClick={reload}>Try again</Button>
  </div>
  if (!accounts) return <SelectorListSkeleton kind="connector" />
  if (!accounts.length) return <p className="text-sm text-muted-foreground">{emptyMessage}</p>
  const suffixCounts = new Map<string, number>()
  for (const { id } of accounts) suffixCounts.set(id.slice(-8), (suffixCounts.get(id.slice(-8)) ?? 0) + 1)
  const query = search.trim().toLowerCase()
  const matching = accounts.filter(account => `${account.display_name} ${account.toolkit_slug} ${account.id}`.toLowerCase().includes(query))
  return <>
    <input aria-label="Filter connectors" placeholder="Find a connector" value={search} onChange={event => setSearch(event.target.value)}
      className="w-full rounded-md border bg-background p-1 text-sm" />
    <div className="grid max-h-44 grid-cols-1 gap-2 overflow-y-auto text-sm">
      {matching.map(account => <label key={account.id} className="flex min-w-0 items-center gap-2">
        <input type="radio" name={group} checked={account.id === selectedId} onChange={() => onSelect(account.id)} />
        <ConnectorLogo compact src={connectorToolkitLogo(account.toolkit_slug)} name={account.toolkit_slug} />
        <span className="min-w-0 break-words">{account.display_name || account.toolkit_slug}
          <span className="block text-xs text-muted-foreground">{account.toolkit_slug} · Account {suffixCounts.get(account.id.slice(-8)) === 1 ? `…${account.id.slice(-8)}` : account.id}</span>
        </span>
      </label>)}
      {!matching.length && <p role="status" className="text-muted-foreground">No matching connectors.</p>}
    </div>
  </>
}