"use client"

import { useState } from "react"
import { Button } from "@/app/components/ui/button"
import { Plug } from "@/app/components/ui/icons"
import { ConnectorAccountPicker, useConnectorPickerAccounts } from "@/app/connectors/connector-account-picker"
import { ConnectorLogo, connectorToolkitLogo } from "@/app/connectors/connector-logo"
import { TaskConnectorAuthorization } from "./task-connector-authorization"

export function WorkflowTaskConnector({ siteId, instanceId, nodeId, selectedId, onSave }: {
  siteId: string
  instanceId: string
  nodeId: string
  selectedId?: string | null
  onSave: (id: string | null) => Promise<unknown>
}) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const [authorizationOpen, setAuthorizationOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  // Unconfigured steps only need to load the account list when the picker opens.
  const resource = useConnectorPickerAccounts(pickerOpen || selectedId ? siteId : undefined, "visible")
  const selectedAccount = resource.accounts?.find(account => account.id === selectedId)
  const accountSuffix = selectedId?.slice(-8)
  const accountReference = accountSuffix && (resource.accounts?.some(account =>
    account.id !== selectedId && account.id.endsWith(accountSuffix)) ? selectedId : `…${accountSuffix}`)
  async function save(id: string | null) {
    if (saving || (id !== null && !resource.accounts?.some(account => account.id === id))) return
    setSaving(true)
    setFailed(false)
    try {
      await onSave(id)
      setPickerOpen(false)
    } catch {
      setFailed(true)
    } finally {
      setSaving(false)
    }
  }
  return <div className="flex flex-col gap-1 border-t pt-2">
    <div className="flex items-center justify-between">
      <span className="text-[11px] font-medium">Connector</span>
      <ConnectorAccountPicker open={pickerOpen} onOpenChange={setPickerOpen} align="end" resource={resource}
        description="Choose an account for this task. Selecting an account does not grant execution access."
        emptyMessage="No visible connector accounts."
        selectedId={selectedId} onSelect={id => void save(id)} onClear={selectedId ? () => void save(null) : undefined}
        disabled={saving} trigger={
          <Button type="button" size="sm" variant="outline" className="gap-2" disabled={saving || !siteId}>
            <Plug className="h-4 w-4" aria-hidden={true} />
            {selectedId ? "Change connector" : "Select connector"}
          </Button>
        } />
    </div>
    {selectedId && <div className="flex min-w-0 items-center gap-2 rounded-xl border bg-background p-2 text-xs">
      {selectedAccount ? <ConnectorLogo compact src={connectorToolkitLogo(selectedAccount.toolkit_slug)} name={selectedAccount.toolkit_slug} />
        : <Plug className="size-4 shrink-0 text-muted-foreground" aria-hidden={true} />}
      <div className="min-w-0 break-words">
        <p className="font-medium">{selectedAccount ? selectedAccount.display_name || selectedAccount.toolkit_slug
          : resource.accounts || resource.error ? "Saved connector details unavailable" : "Loading saved connector…"}</p>
        <p className="text-muted-foreground">{selectedAccount && `${selectedAccount.toolkit_slug} · `}Account {accountReference}</p>
      </div>
    </div>}
    {failed && <p role="alert">Could not confirm the change. Reload the task to check its saved selection.</p>}
    <p className="text-[11px] text-muted-foreground">Optional. No sandbox required. Selecting an account does not grant execution access.</p>
    <details onToggle={event => setAuthorizationOpen(event.currentTarget.open)} className="text-xs">
      <summary className="cursor-pointer font-medium">Manage scheduled access</summary>
      {authorizationOpen && <>
        {selectedId && resource.error ? <div role="alert">
          Could not load connectors. <Button type="button" variant="outline" size="sm" onClick={resource.reload}>Try again</Button>
        </div> : null}
        <TaskConnectorAuthorization key={`${nodeId}:${selectedId ?? ''}`} siteId={siteId} instanceId={instanceId}
          nodeId={nodeId} selectedId={selectedId} toolkit={selectedAccount?.toolkit_slug} />
      </>}
    </details>
  </div>
}