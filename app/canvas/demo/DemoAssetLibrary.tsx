import { useEffect, useState } from 'react'
import { liveQuery } from 'dexie'
import { AssetSearchInput } from '@/app/components/canvas/editor/AssetSearchInput'
import { AssetShelfSkeleton } from '@/app/components/canvas/editor/AssetShelfSkeleton'
import { AssetUploadButton } from '@/app/components/canvas/editor/AssetUploadButton'
import { AssetUploadTile } from '@/app/components/canvas/editor/AssetUploadTile'
import { Button } from '@/app/components/ui/button'
import { AssetTypeArtwork, ShelfGrid, ShelfTile } from '@/app/components/canvas/editor/ShelfTiles'
import type { ShelfDragStart, ShelfLayer } from '@/app/components/canvas/editor/shelf-drag'
import { assetKind, type CanvasBinAsset } from '@/lib/canvas/source-formats'
import { isKnownDemoSite } from '@/lib/demo-data/registry'
import { canvasPosterColors } from './fixtures'
import { readDemoAssetPreviews, type DemoAssetPreview } from './workspace-assets'
import { DemoAssetError, importDemoAsset, listDemoLocalAssets, type DemoLocalAsset } from './recorded-media'

// Bundled artwork only. No private asset IDs or URLs enter the demo document.
const bundledArt = [
  { name: 'Orbit badge', color: canvasPosterColors[0][1], path: 'M60 8a52 52 0 1 0 0 104a52 52 0 1 0 0 -104 M60 32a28 28 0 1 1 0 56a28 28 0 1 1 0 -56' },
  { name: 'Mountain peaks', color: canvasPosterColors[1][1], path: 'M0 104L39 32L62 68L82 44L120 104Z' },
  { name: 'Studio spark', color: canvasPosterColors[2][1], path: 'M60 4L73 47L116 60L73 73L60 116L47 73L4 60L47 47Z' },
] as const

type Asset = typeof bundledArt[number]
function artworkLayer(asset: Asset): ShelfLayer {
  return { kind: 'svg', name: asset.name, html: `<svg width="100%" height="100%" viewBox="0 0 120 120"><path fill="${asset.color}" d="${asset.path}"/></svg>` }
}

type Props = { siteId: string; canEdit: boolean; insert: (layer: ShelfLayer) => void; onAsset: (asset: CanvasBinAsset) => void; startDrag: ShelfDragStart }

export function DemoAssetLibrary(props: Props) {
  if (!isKnownDemoSite(props.siteId)) return null
  return <WorkspaceShelf key={props.siteId} {...props} />
}

function WorkspaceShelf({ siteId, canEdit, insert, onAsset, startDrag }: Props) {
  const [previews, setPreviews] = useState<DemoAssetPreview[] | 'unavailable' | null>(null)
  const [query, setQuery] = useState('')
  const [selected, select] = useState<string | null>(null)
  const [localAssets, setLocalAssets] = useState<DemoLocalAsset[]>([])
  const [adding, setAdding] = useState<File | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const subscription = liveQuery(() => listDemoLocalAssets(siteId)).subscribe({ next: setLocalAssets, error: () => setLocalAssets([]) })
    return () => subscription.unsubscribe()
  }, [siteId])
  useEffect(() => {
    let active = true
    readDemoAssetPreviews(siteId).then(
      items => { if (active) setPreviews(items) },
      () => { if (active) setPreviews('unavailable') },
    )
    return () => { active = false }
  }, [siteId])

  async function addFile(file: File) {
    if (!canEdit || adding) return
    setAdding(file); setError('')
    try {
      const asset = await importDemoAsset(siteId, file)
      setQuery(''); select(asset.id)
    } catch (cause) {
      setError(cause instanceof DemoAssetError ? cause.message : 'Could not add this file to the browser. Try again.')
    } finally { setAdding(null) }
  }

  const search = query.trim().toLowerCase()
  const matches = ({ name }: { name: string }) => name.toLowerCase().includes(search)
  const workspace = Array.isArray(previews) ? previews.filter(matches) : []
  const art = bundledArt.filter(matches)
  const chosenArt = art.find(item => item.name === selected)
  const local = localAssets.filter(matches)
  const imports = local.filter(item => item.importedAt !== undefined)
  const recordings = local.filter(item => item.importedAt === undefined)
  const chosenImport = imports.find(item => item.id === selected && item.kind !== 'file')
  const chosenRecording = recordings.find(item => item.id === selected)

  return <section aria-label="Asset library" className="flex min-w-0 flex-col gap-3">
    <AssetSearchInput value={query}
      onChange={event => { setQuery(event.target.value); select(null) }} />
    {!!recordings.length && <section role="group" aria-label="Local recordings" className="space-y-2">
      <h3 className="text-sm font-semibold">Local recordings</h3>
      <ShelfGrid>{recordings.map(item => {
        const layer: ShelfLayer = { kind: item.kind === 'video' ? 'video' : 'audio', name: item.name, assetId: item.id }
        return <ShelfTile key={item.id} name={item.name} kind={item.kind} detail="This browser only" selected={selected === item.id}
          onClick={() => select(item.id)} onDragStart={canEdit ? event => startDrag(event, { type: 'layer', layer }) : undefined}>
          <AssetTypeArtwork kind={item.kind} mime={item.mime} />
        </ShelfTile>
      })}</ShelfGrid>
      {canEdit && chosenRecording && <Button type="button" size="sm" variant="outline" onClick={() => insert({ kind: chosenRecording.kind === 'video' ? 'video' : 'audio', name: chosenRecording.name, assetId: chosenRecording.id })}>Insert at playhead</Button>}
    </section>}

    {previews === 'unavailable' && <p role="alert" className="text-xs text-muted-foreground">Workspace assets are unavailable.</p>}
    {(previews === null || canEdit || workspace.length > 0 || imports.length > 0) && <section role="group" aria-label="Workspace assets" className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Workspace assets</h3>
        {canEdit && <AssetUploadButton busy={!!adding} instructions="Choose a file to save in this browser. Nothing is uploaded to the workspace." onFile={file => void addFile(file)} />}
      </div>
      {previews === null && <AssetShelfSkeleton />}
      {workspace.length > 0 && <p className="text-xs text-muted-foreground">Sample workspace files can’t be opened or inserted in the demo.</p>}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      {canEdit && chosenImport && <Button type="button" size="sm" variant="outline" onClick={() => onAsset(chosenImport)}>{chosenImport.kind === 'font' ? 'Apply font' : 'Insert at playhead'}</Button>}
      {(adding || imports.length > 0 || workspace.length > 0) && <ShelfGrid>
        {adding && <AssetUploadTile file={adding} state={{phase:'saving'}}/>}
        {imports.map(item => {
        const canInsert = canEdit && item.kind !== 'file'
        return <ShelfTile key={item.id} name={item.name} kind={item.kind}
          detail={item.kind === 'file' ? 'Library only · This browser only' : 'This browser only'}
          selected={selected === item.id} onClick={() => select(item.id)}
          onDoubleClick={canInsert ? () => onAsset(item) : undefined}
          onDragStart={canInsert ? event => { select(item.id); startDrag(event, { type: 'asset', asset: item }) } : undefined}>
          <AssetTypeArtwork kind={item.kind} mime={item.mime} />
        </ShelfTile>
      })}{workspace.map(item => {
        const kind = assetKind(item.mime)
        return <ShelfTile key={item.id} name={item.name} kind={kind} detail="Preview only"
          selected={selected === item.id} onClick={() => select(item.id)}>
          <AssetTypeArtwork kind={kind} mime={item.mime} />
        </ShelfTile>
      })}</ShelfGrid>}
    </section>}

    {art.length > 0 && <section role="group" aria-label="Bundled artwork" className="space-y-2">
      <h3 className="text-sm font-semibold">Bundled artwork</h3>
      <p className="text-xs text-muted-foreground">{canEdit
        ? 'Select artwork to insert at the playhead, or drag it to the viewer or timeline.'
        : 'Open an editable revision to insert artwork.'}</p>
      <ShelfGrid>{art.map(item => <ShelfTile key={item.name} name={item.name} kind="SVG" selected={selected === item.name}
        onClick={() => select(item.name)} onDoubleClick={canEdit ? () => insert(artworkLayer(item)) : undefined}
        onDragStart={canEdit ? event => { select(item.name); startDrag(event, { type: 'layer', layer: artworkLayer(item) }) } : undefined}>
        <svg aria-hidden="true" viewBox="0 0 120 120"><path fill={item.color} d={item.path} /></svg>
      </ShelfTile>)}</ShelfGrid>
      {canEdit && chosenArt && <Button type="button" size="sm" variant="outline" onClick={() => insert(artworkLayer(chosenArt))}>Insert at playhead</Button>}
    </section>}
    {Array.isArray(previews) && !adding && !workspace.length && !art.length && !local.length && <p className="text-xs text-muted-foreground">No matching assets.</p>}
  </section>
}