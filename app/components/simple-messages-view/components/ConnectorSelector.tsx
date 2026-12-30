"use client"

import { useState } from "react"
import { Button } from "@/app/components/ui/button"
import { Plug } from "@/app/components/ui/icons"
import { ConnectorAccountPicker, useConnectorPickerAccounts } from "@/app/connectors/connector-account-picker"
import { ConnectorLogo, connectorToolkitLogo } from "@/app/connectors/connector-logo"
import { isRobotConnectorId } from "@/lib/navigation/robot-connector-hint"

type Props = {
  menuLabel?: string
  siteId?: string
  canSelect: boolean
  selectedId?: string | null
  selectedName?: string
  selectedToolkit?: string
  onChange: (id?: string) => void
  disabled?: boolean
}

export function ConnectorSelector({ siteId, canSelect, selectedId, selectedName, selectedToolkit, onChange, disabled, menuLabel }: Props) {
  const [open, setOpen] = useState(false)
  const resource = useConnectorPickerAccounts(open && canSelect ? siteId : undefined, "usable")
  const selectedLabel = selectedName && isRobotConnectorId(selectedId)
    ? `${selectedName} · ${selectedId.slice(-8)}` : selectedName
  return <ConnectorAccountPicker key={siteId} open={open} onOpenChange={setOpen} resource={resource}
    description="Choose the account Ask should use. Match its ID here if Ask asks which connection you mean."
    unavailableMessage={siteId && canSelect ? undefined : "Connectors are unavailable in this conversation."}
    emptyMessage="No usable connectors in this workspace."
    selectedId={selectedId} onSelect={onChange} onClear={selectedId !== undefined ? () => onChange() : undefined}
    disabled={disabled} trigger={
      <Button type="button" data-composer-tool variant="secondary" size="sm" disabled={disabled || !siteId}
        aria-label={selectedLabel ? `Select connector: ${selectedLabel}` : "Select connector"}
        title={selectedLabel || "Connectors"} className="relative h-8 px-2 sm:px-3">
        {selectedToolkit ? <ConnectorLogo compact src={connectorToolkitLogo(selectedToolkit)} name={selectedToolkit} />
          : <Plug className="h-4 w-4 text-sky-600" />}
        <span data-tool-label className="hidden max-w-24 truncate sm:inline">{selectedName || menuLabel || "connectors"}</span>
        {selectedId && <span data-tool-indicator aria-hidden="true" className="absolute right-1 top-1 size-1.5 rounded-full bg-sky-600 sm:hidden" />}
      </Button>
    } />
}