'use client'

import { useId, useState } from 'react'
import { Button } from '@/app/components/ui/button'
import { ChevronDown, ChevronUp, Target } from '@/app/components/ui/icons'
import { ComposerAppendix } from '../simple-messages-view/components/ComposerAppendix'
import type { ScreenSelection } from './contract'

function selectionName({ label, hint }: ScreenSelection) {
  const time = hint.view.playhead_ms
  const name = label ?? (hint.selection.length ? `${hint.selection.length} selected` : hint.resource.kind === 'canvas' ? 'Whole Canvas' : 'Asset')
  return time === undefined ? name : `${name} · ${String(Math.floor(time / 60000)).padStart(2, '0')}:${((time % 60000) / 1000).toFixed(3).padStart(6, '0')}`
}

/** The host supplies the context chip, not a chat timeline or a second composer. */
export function ScreenSelectionAppendix({ selection, dismissed = false, onDismiss, busy }: {
  selection: ScreenSelection; dismissed?: boolean; onDismiss?: () => void; busy?: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const detailsId = useId()
  return <ComposerAppendix>
    <div className="flex min-w-0 items-center gap-2">
      {!dismissed ? <button type="button" aria-expanded={expanded} aria-controls={detailsId}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded text-left text-sm font-medium text-muted-foreground transition-colors hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring"
        onClick={() => setExpanded(open => !open)}>
        <Target aria-hidden className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate">Using selection: {selectionName(selection)}</span>
        <span className="grid size-6 shrink-0 place-items-center">
          {expanded ? <ChevronUp aria-hidden className="size-3" /> : <ChevronDown aria-hidden className="size-3" />}
        </span>
      </button> : <span className="min-w-0 flex-1 text-sm text-muted-foreground">No selection or playhead for this message</span>}
      {onDismiss && <Button type="button" variant="ghost" size="sm" className="h-6 shrink-0 px-2 text-xs" disabled={busy}
        onClick={() => { setExpanded(false); onDismiss() }}>{dismissed ? 'Include' : 'Dismiss'}</Button>}
    </div>
    {!dismissed && <div id={detailsId} hidden={!expanded} className="mt-2 max-h-48 overflow-y-auto break-all text-xs text-muted-foreground">
      <p>{selection.hint.resource.kind} {selection.hint.resource.id}
        {selection.hint.resource.kind === 'canvas' && ` · v${selection.hint.resource.version}`}</p>
      {selection.hint.selection.map((ref, i) => <p key={i}>{ref.kind}: {'id' in ref ? ref.id : `${ref.layer_id} (${ref.source_range.start}–${ref.source_range.end})`}</p>)}
    </div>}
  </ComposerAppendix>
}