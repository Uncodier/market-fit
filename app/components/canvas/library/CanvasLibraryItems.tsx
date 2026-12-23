import { libraryGrid } from "./CanvasLibrarySkeleton"
import type { ReactNode } from 'react'
import { Badge } from '@/app/components/ui/badge'
import { Button } from '@/app/components/ui/button'
import { Card } from '@/app/components/ui/card'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/app/components/ui/dropdown-menu'
import { Archive, CanvasLayers, Copy, MoreHorizontal, Pencil, RotateCcw } from '@/app/components/ui/icons'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/app/components/ui/table'
import type { CanvasListItem } from '@/lib/canvas/contracts'
import type { ProjectAction } from './CanvasProjectForm'

export type CanvasLibraryItemProps = {
  items: CanvasListItem[]
  canCreate: boolean
  canEdit: boolean
  canArchive: boolean
  onChoose: (item: CanvasListItem) => void
  onAction: (action: ProjectAction) => void
  renderPreview?: (item: CanvasListItem) => ReactNode
}

type ItemProps = Omit<CanvasLibraryItemProps, 'items'> & { item: CanvasListItem; pick?: boolean }
export { libraryGrid } from "./CanvasLibrarySkeleton"
const focus = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring'

function Actions({ item, pick, canCreate, canEdit, canArchive, onAction }: ItemProps) {
  const rename = !pick && !item.archived_at && canEdit
  if (!canCreate && !rename && (pick || !canArchive)) return null
  return <DropdownMenu>
    <DropdownMenuTrigger asChild><Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label={`Actions for ${item.title}`}><MoreHorizontal size={16} /></Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      {canCreate && <DropdownMenuItem onSelect={() => onAction({ kind: 'clone', item })}><Copy />Make a copy</DropdownMenuItem>}
      {rename && <DropdownMenuItem onSelect={() => onAction({ kind: 'rename', item })}><Pencil />Rename</DropdownMenuItem>}
      {!pick && canArchive && <DropdownMenuItem onSelect={() => onAction({ kind: item.archived_at ? 'unarchive' : 'archive', item })}>
        {item.archived_at ? <RotateCcw /> : <Archive />}{item.archived_at ? 'Unarchive' : 'Archive'}
      </DropdownMenuItem>}
    </DropdownMenuContent>
  </DropdownMenu>
}

function dimensions(item: CanvasListItem) {
  return item.width && item.height ? `${item.width} × ${item.height}` : null
}

function description(item: CanvasListItem) {
  return [dimensions(item), item.duration_ms && `${item.duration_ms / 1000}s`].filter(Boolean).join(' · ') || 'Dimensions not recorded'
}

function Edited({ item }: { item: CanvasListItem }) {
  const date = new Date(item.updated_at)
  return <time dateTime={item.updated_at} title={date.toLocaleString()}>{date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</time>
}

function Glyph() {
  return <span aria-hidden className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg border bg-secondary text-muted-foreground"><CanvasLayers size={20} /></span>
}

/** The list returns geometry, not authored thumbnails. Outline the saved stage without loading document content. */
function StageOutline({ item }: { item: CanvasListItem }) {
  const ratio = item.width && item.height ? item.width / item.height : null
  return <div className="absolute inset-0 grid place-items-center bg-[radial-gradient(hsl(var(--border))_1px,transparent_1px)] [background-size:12px_12px]">
    {ratio ? <svg viewBox="0 0 160 90" className="h-3/4 w-3/4 text-muted-foreground/50" fill="none" aria-hidden>
      <rect x={(160 - Math.min(144, 76 * ratio)) / 2} y={(90 - Math.min(76, 144 / ratio)) / 2}
        width={Math.min(144, 76 * ratio)} height={Math.min(76, 144 / ratio)} rx="2" stroke="currentColor" className="fill-background" />
    </svg> : null}
    <span className="absolute grid size-10 place-items-center rounded-lg bg-secondary text-muted-foreground"><CanvasLayers size={22} /></span>
  </div>
}

function GridItem(props: ItemProps) {
  const { item, onChoose, renderPreview } = props
  return <Card className="group relative h-full overflow-hidden rounded-xl transition-shadow hover:shadow-md">
    <div aria-hidden className="relative flex aspect-video items-center justify-center overflow-hidden border-b bg-secondary/60">
      {renderPreview?.(item) ?? <StageOutline item={item} />}
    </div>
    <div className="p-4"><div className="flex items-center justify-between gap-2">
      <span className="min-w-0 truncate font-medium">{item.title}</span>
      <button type="button" onClick={() => onChoose(item)} aria-label={`Open: ${item.title}`} title={item.title}
        className={`absolute inset-0 z-10 cursor-pointer rounded-xl ${focus}`} />
      <div className="relative z-20 -mr-1"><Actions {...props} /></div>
    </div>
      <p className="mt-1 text-xs text-muted-foreground">{description(item)}</p>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"><Badge variant="secondary">v{item.head_version}</Badge><span>Edited <Edited item={item} /></span></div>
    </div>
  </Card>
}

function CompactItem(props: ItemProps) {
  const { item, onChoose } = props
  return <Card className="flex items-center gap-1 rounded-xl p-2">
    <button type="button" onClick={() => onChoose(item)} aria-label={`Edit original: ${item.title}`} className={`flex min-w-0 flex-1 items-center gap-3 rounded-lg p-2 text-left ${focus}`}>
      <Glyph /><span className="min-w-0"><span className="block truncate font-medium">{item.title}</span>
        <span className="block text-xs text-muted-foreground">{description(item)}</span>
        <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><Badge variant="secondary">v{item.head_version}</Badge><Edited item={item} /></span>
      </span>
    </button><Actions {...props} pick />
  </Card>
}

export function CanvasLibraryItems({ items, mode, ...props }: CanvasLibraryItemProps & { mode: 'grid' | 'list' | 'pick' }) {
  if (mode !== 'list') return <ul className={mode === 'pick' ? 'space-y-2' : libraryGrid}>{items.map(item => <li key={item.id} className="min-w-0">
    {mode === 'pick' ? <CompactItem item={item} {...props} /> : <GridItem item={item} {...props} />}
  </li>)}</ul>

  return <div className="overflow-hidden rounded-xl border bg-card shadow-sm"><Table aria-label="Canvases" className="table-auto">
    <TableHeader><TableRow><TableHead>Title</TableHead><TableHead className="hidden md:table-cell">Dimensions</TableHead><TableHead className="hidden md:table-cell">Duration</TableHead>
      <TableHead className="hidden sm:table-cell">Version</TableHead><TableHead className="hidden sm:table-cell">Last edited</TableHead><TableHead className="w-12"><span className="sr-only">Actions</span></TableHead>
    </TableRow></TableHeader>
    <TableBody>{items.map(item => <TableRow key={item.id} className="hover:bg-secondary/40">
      <TableCell className="w-2/5 max-w-0"><button type="button" aria-label={`Open: ${item.title}`} onClick={() => props.onChoose(item)} className={`flex w-full items-center gap-3 rounded-lg text-left ${focus}`}>
        <Glyph /><span className="min-w-0"><span className="block truncate font-medium" title={item.title}>{item.title}</span>
          <span className="block text-xs text-muted-foreground md:hidden">{description(item)}</span>
          <span className="block text-xs text-muted-foreground sm:hidden">v{item.head_version} · <Edited item={item} /></span>
        </span>
      </button></TableCell>
      <TableCell className="hidden md:table-cell">{dimensions(item) ?? '—'}</TableCell><TableCell className="hidden md:table-cell">{item.duration_ms ? `${item.duration_ms / 1000}s` : '—'}</TableCell>
      <TableCell className="hidden sm:table-cell"><Badge variant="secondary">v{item.head_version}</Badge></TableCell><TableCell className="hidden sm:table-cell"><Edited item={item} /></TableCell>
      <TableCell className="px-2 text-right"><Actions item={item} {...props} /></TableCell>
    </TableRow>)}</TableBody>
  </Table></div>
}
