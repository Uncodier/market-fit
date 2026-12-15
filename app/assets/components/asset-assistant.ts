import { useState } from 'react'
import { useScreenAssistantAccess } from '@/app/components/screen-assistant/use-screen-assistant-access'
import { type ScreenAssistantAdapter, type ScreenSelection } from '@/app/components/screen-assistant/contract'

type AssetRef = { id: string; site_id: string; name: string }

export function useAssetAssistant(assets: AssetRef[], available: boolean) {
  const scope = useScreenAssistantAccess('assets')
  // Track a reference, never retain an asset row, URL, file contents or thumbnail.
  const [chosen, setChosen] = useState<{ owner: string; id: string } | null>(null), [open, setOpen] = useState(false)
  const owner = scope && available ? `${scope.actorId}:${scope.siteId}` : null
  const asset = owner && chosen?.owner === owner ? assets.find(row => row.id === chosen.id && row.site_id === scope?.siteId) : undefined
  if (chosen && !asset) { setChosen(null); setOpen(false) }
  const selection: ScreenSelection | null = asset ? { label: asset.name, hint: { schema_version: 1, screen_key: 'assets',
    resource: { kind: 'asset', id: asset.id }, selection: [{ kind: 'asset', id: asset.id }], view: { mode: 'library' } } } : null
  const adapter: ScreenAssistantAdapter | null = scope && selection ? {
    binding: { ...scope, screen: 'assets', resourceId: selection.hint.resource.id, readOnly: true }, selection, freezeBeforeSend: async () => selection,
  } : null
  return { adapter, open: !!adapter && open, setOpen, ask: owner ? (id: string) => { setChosen({ owner, id }); setOpen(true) } : undefined }
}