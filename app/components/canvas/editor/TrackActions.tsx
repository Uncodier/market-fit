import { useSyncExternalStore, type ReactNode } from 'react'
import type { CanvasLayer, CanvasLayerPatch } from '@/lib/canvas/model-types'
import { Copy, CopyPlus, ArrowUp, ArrowDown, Eye, EyeOff, Lock, SplitSquareHorizontal, Trash2, UnlockKeyhole } from '@/app/components/ui/icons'
import { IconAction } from './controls'
import type { CanvasClock } from './clock'

type Props = { inspect: ReactNode; canEdit: boolean; layer: CanvasLayer; patch: (patch: CanvasLayerPatch) => void; operate: (action: 'duplicate'|'forward'|'backward'|'delete') => void;
  clock: CanvasClock; onSplit?: () => void; onCopy?: () => void }
function SplitAction({clock,layer,split}: {clock: CanvasClock; layer: CanvasLayer; split: () => void}) {
  const available = () => { const {time,playing}=clock.get();return !playing&&!layer.locked&&time>layer.inMs&&time<layer.outMs }
  const enabled = useSyncExternalStore(clock.subscribe,available,available)
  return <IconAction disabled={!enabled} label="Split at playhead" onClick={split}><SplitSquareHorizontal size={16}/></IconAction>
}
export function TrackActions({layer,patch,operate,inspect,canEdit,clock,onSplit,onCopy}: Props) {
  if (!inspect&&!canEdit) return null
  const lockLabel = layer.locked ? 'Unlock' : 'Lock', LockIcon = layer.locked ? UnlockKeyhole : Lock
  const visibilityLabel = layer.hidden ? 'Show' : 'Hide', VisibilityIcon = layer.hidden ? Eye : EyeOff
  return <div role="group" aria-label={`Actions for ${layer.name}`} className="flex items-center gap-1">
    {inspect}
    {canEdit&&<>
      <IconAction label={lockLabel} tooltipLabel={`${lockLabel} layer`} onClick={()=>patch({locked:!layer.locked})}><LockIcon size={16}/></IconAction>
      {onSplit&&<SplitAction clock={clock} layer={layer} split={onSplit}/>}
      {onCopy&&<IconAction label="Copy clip" tooltipLabel="Copy clip for pasting" onClick={onCopy}><Copy size={16}/></IconAction>}
      <IconAction label={visibilityLabel} tooltipLabel={`${visibilityLabel} layer`} disabled={layer.locked} onClick={()=>patch({hidden:!layer.hidden})}><VisibilityIcon size={16}/></IconAction>
      <IconAction disabled={layer.locked} label="Duplicate layer" tooltipLabel="Duplicate layer in this timeline" onClick={()=>operate('duplicate')}><CopyPlus size={16}/></IconAction>
      <IconAction disabled={layer.locked} label="Bring forward" onClick={()=>operate('forward')}><ArrowUp size={16}/></IconAction>
      <IconAction disabled={layer.locked} label="Send backward" onClick={()=>operate('backward')}><ArrowDown size={16}/></IconAction>
      <IconAction disabled={layer.locked} label="Delete layer" onClick={()=>operate('delete')}><Trash2 size={16}/></IconAction>
    </>}
  </div>
}
