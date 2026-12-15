import type { CanvasDocument } from '@/lib/canvas/model-types'
import { ToggleGroup, ToggleGroupItem } from '@/app/components/ui/toggle-group'

export function LayerPicker({doc,id,onSelect}:{doc:CanvasDocument;id?:string;onSelect:(s:string)=>void}) {
  if(!doc.layers.length)return null
  return <ToggleGroup type="single" role="radiogroup" aria-label="Layers" value={id??''} onValueChange={onSelect}
    className="h-auto max-w-full justify-start overflow-x-auto">
    {[...doc.layers].reverse().map(l=><ToggleGroupItem key={`${l.id}:${l.range.start}`} value={l.id}>
      {l.name}{l.locked?' · locked':''}{l.hidden?' · hidden':''}
    </ToggleGroupItem>)}
  </ToggleGroup>
}
