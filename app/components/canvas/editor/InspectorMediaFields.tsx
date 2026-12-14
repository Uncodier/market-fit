import { Button } from '@/app/components/ui/button'
import { Image } from '@/app/components/ui/icons'
import type { CanvasLayer, CanvasLayerPatch } from '@/lib/canvas/model-types'
import { Choice, DraftField } from './controls'
import type { CanvasDraftSession } from './draft-session'
import { InspectorSection } from './InspectorSection'
import css from './canvas-inspector.module.css'

const positions = [
  ['Top left', '0% 0%'], ['Top center', '50% 0%'], ['Top right', '100% 0%'],
  ['Center left', '0% 50%'], ['Center', '50% 50%'], ['Center right', '100% 50%'],
  ['Bottom left', '0% 100%'], ['Bottom center', '50% 100%'], ['Bottom right', '100% 100%'],
] as const

function positionKey(value: string) {
  const [a, b] = value.split(/\s+/)
  const vertical = a === 'top' || a === 'bottom' || a === 'center' && (b === 'left' || b === 'right')
  const [x, y] = vertical ? [b, a] : [a, b]
  return `${x === 'left' ? '0%' : x === 'right' ? '100%' : !x || x === 'center' ? '50%' : x} ${y === 'top' ? '0%' : y === 'bottom' ? '100%' : !y || y === 'center' ? '50%' : y}`
}

export function InspectorMediaFields({ layer, session, choose, patch }: {
  layer: CanvasLayer; session: CanvasDraftSession; choose: (patch: CanvasLayerPatch) => void; patch: (patch: CanvasLayerPatch) => void
}) {
  const position = layer.style['object-position'] ?? '50% 50%', current = positionKey(position)
  return <InspectorSection title="Media" icon={Image}>
    <Choice property label="Media fit" options={[{value:'contain',label:'Contain'},{value:'cover',label:'Cover'}]}
      value={layer.attrs['data-fit'] ?? 'contain'} onChange={fit => choose({ fit: fit as 'contain' | 'cover' })} />
    <div className={css.mediaPosition}>
      <DraftField session={session} label="Crop focus" value={position} onCommit={value => patch({ style: { 'object-position': value } })} />
      <div role="group" aria-label="Crop positions" className={css.cropGrid}>
        {positions.map(([name, value]) => <Button type="button" variant="ghost" size="icon" key={value} aria-label={name} title={name} data-canvas-control-action
          aria-pressed={current === value} onClick={() => { if (current !== value) choose({ style: { 'object-position': value } }) }}>
          <span aria-hidden="true" />
        </Button>)}
      </div>
    </div>
  </InspectorSection>
}