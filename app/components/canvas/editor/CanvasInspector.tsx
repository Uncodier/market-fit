import { useState, useSyncExternalStore, type ReactNode } from 'react'
import { AlignLeft, AlignCenter, AlignRight, AlignJustify, Circle, Clock, Code, Eye, File, Image, Keyframe, Maximize, PenTool, Polygon, Rectangle, Sparkles, Speaker, Target, Triangle, Type, Video, type LucideIcon } from '@/app/components/ui/icons'
import { ToggleGroup, ToggleGroupItem } from '@/app/components/ui/toggle-group'
import { geometryFields, easingNames, type CanvasGeometry, type CanvasLayer, type CanvasLayerPatch, type GeometryField, type CanvasTransition, type CanvasKey } from '@/lib/canvas/model-types'
import type { CanvasLayerEdit } from '@/lib/canvas/document'
import { minPolygonSides, maxPolygonSides } from '@/lib/canvas/polygon'
import type { CanvasPresetShape } from '@/lib/canvas/preset-shape'
import { sampleCanvasGeometry } from '@/lib/canvas/runtime'
import { Action, Choice, DraftField } from './controls'
import { CanvasPropertyRow } from './CanvasField'
import { InspectorColorField } from './InspectorColorField'
import { InspectorMediaFields } from './InspectorMediaFields'
import { InspectorSection } from './InspectorSection'
import { OpacitySlider } from './OpacitySlider'
import type { CanvasDraftSession } from './draft-session'
import type { CanvasClock } from './clock'
import css from './canvas-inspector.module.css'

type Props = { layer:CanvasLayer; session:CanvasDraftSession; clock:CanvasClock; patch:(patch:CanvasLayerEdit)=>void;
  onPoseEdit:(time:number,changes:Partial<CanvasGeometry>,focus?:HTMLElement)=>void; compact:boolean; report:(s:string)=>void; shape?:CanvasPresetShape; svgMedia?:boolean }
export const geometryLabels = {x:'X (px)', y:'Y (px)', w:'Width (px)', h:'Height (px)', rotate:'Rotation (degrees)', opacity:'Opacity'}
const alignmentIcons = {left: AlignLeft, center: AlignCenter, right: AlignRight, justify: AlignJustify}
const transitions:CanvasTransition[]=['none','fade','slide-up','zoom']
const layerIcons: Record<CanvasLayer['kind'], LucideIcon> = {text: Type, box: Rectangle, image: Image, video: Video, audio: Speaker, file: File, svg: PenTool, html: Code}

function PoseFields({layer,clock,compact,session,onPoseEdit,report,styleFields}:Props & {styleFields: ReactNode}) {
  const {time,playing}=useSyncExternalStore(clock.subscribe,clock.get,clock.get)
  const inside=time>=layer.inMs && time<layer.outMs
  const pose=sampleCanvasGeometry(layer,time)
  const unavailable = playing || !inside
  const numeric = (f: Exclude<GeometryField, 'opacity'>, displayLabel: string) => <DraftField key={f}
    label={geometryLabels[f]} displayLabel={displayLabel} session={session} number property value={pose[f]} after={f==='rotate'?'°':'px'}
    onCommit={(s,origin)=>onPoseEdit(time,{[f]:Number(s)},origin)}/>
  const adjust = (opacity: number, origin: HTMLInputElement) => {
    if (playing || !inside || clock.get().time !== time || clock.get().playing) return
    try { onPoseEdit(time,{opacity},origin); report('') }
    catch (e) { report(e instanceof Error ? e.message : 'Could not update opacity.') }
  }
  return <>
    <InspectorSection title="Position" icon={Target}>
      <fieldset className={css.stack} disabled={unavailable}>{numeric('x','X')}{numeric('y','Y')}</fieldset>
      {unavailable && <p className="text-xs text-muted-foreground">{playing?'Pause to edit this pose.':'Move the playhead inside this clip to edit its pose.'}</p>}
    </InspectorSection>
    <InspectorSection title="Size" icon={Maximize}>
      <fieldset className={css.stack} disabled={unavailable}>{numeric('w','Width')}{numeric('h','Height')}</fieldset>
    </InspectorSection>
    {!compact && <InspectorSection title="Styles" icon={Eye}>
      <fieldset className={css.stack} disabled={unavailable}>
        <CanvasPropertyRow label="Opacity"><div className={css.opacityValue}>
          <OpacitySlider value={pose.opacity} disabled={unavailable||layer.locked||!session.editable} onCommit={adjust} />
          <DraftField label="Opacity" hideLabel session={session} number value={Number((pose.opacity*100).toFixed(2))}
            min={0} max={100} step={.01} after="%" onCommit={(s,origin)=>onPoseEdit(time,{opacity:Number(s)/100},origin)}/>
        </div></CanvasPropertyRow>
        {numeric('rotate','Rotate')}
      </fieldset>
      {styleFields}
    </InspectorSection>}
  </>
}

function Keyframes({layer,session,patch,clock,report}:Props) {
  const [property,setProperty]=useState<GeometryField>('x')
  const [idx,setIndex]=useState(0), i=Math.min(idx,Math.max(0,layer.keys.length-1)), key=layer.keys[i]
  function change(p:CanvasKey) { patch({keys:layer.keys.map((k,j)=>j===i?p:k)}) }
  const safely=(fn:()=>void)=>{try{fn()}catch(e){report(e instanceof Error?e.message:'Invalid keyframe.')}}
  return <InspectorSection title={`Keyframes (${layer.keys.length})`} icon={Keyframe} defaultOpen={false}>
    <div className={css.stack}>
      <p className="text-xs text-muted-foreground">Key times are measured from the start of this clip.</p>
      <div className="flex flex-wrap items-end gap-2"><Choice label="Animate property" value={property} options={geometryFields} onChange={s=>setProperty(s as GeometryField)}/>
        <Action onClick={()=>safely(()=>{const {time,playing}=clock.get(),t=time-layer.inMs
          if(playing)throw new Error('Pause to add a keyframe.')
          if(t<0 || time>=layer.outMs)throw new Error('Move the playhead inside this clip first.')
          const existing=layer.keys.findIndex(k=>k.t===t && k[property]!==undefined)
          if(existing>=0){setIndex(existing);return}
          const k={t,[property]:sampleCanvasGeometry(layer,time)[property]}
          patch({keys:[...layer.keys,k]});setIndex(layer.keys.length)
        })}>Add key at playhead</Action></div>
      {key && <><Choice label="Selected keyframe" value={String(i)} onChange={value=>{const j=Number(value);setIndex(j);clock.seek(layer.inMs+layer.keys[j].t)}}
        options={layer.keys.map((k,j)=>({value:String(j),label:`${k.t} ms · ${geometryFields.filter(f=>k[f]!==undefined).join(', ')}`}))}/><div className={css.pairs} key={i}>
        <DraftField session={session} number label="Key time (ms)" value={key.t} onCommit={s=>change({...key,t:Number(s)})}/>
        <Choice label="Easing" options={easingNames} value={key.ease??'linear'} onChange={s=>safely(()=>change({...key,ease:s as CanvasKey['ease'],easeRange:undefined}))}/>
        {geometryFields.filter(f=>key[f]!==undefined).map(f=><DraftField key={f} session={session} number label={`Key ${geometryLabels[f]}`} value={key[f]!} onCommit={s=>change({...key,[f]:Number(s)})}/>)}
      </div><Action onClick={()=>safely(()=>patch({keys:layer.keys.filter((_,j)=>j!==i)}))}>Delete keyframe</Action></>}
    </div>
  </InspectorSection>
}

export function CanvasInspector(props:Props) {
  const {layer:l,session,patch,compact,report,shape,svgMedia}=props
  const disabled=!session.editable||l.locked
  const shapeKind=shape?.type==='polygon'?(shape.sides===3?'Triangle':'Polygon'):shape?.type==='circle'?'Circle':null
  const IdentityIcon=shapeKind==='Triangle'?Triangle:shapeKind==='Polygon'?Polygon:shapeKind==='Circle'?Circle:svgMedia?Image:layerIcons[l.kind]
  const backgroundKey=Object.keys(l.style).reverse().find(key=>key==='background'||key==='background-color')??'background'
  const style=(name:string,v:string)=>patch({style:{[name]:v}})
  const choice=(p:CanvasLayerPatch)=>{try{patch(p);report('')}catch(e){report(e instanceof Error?e.message:'Invalid change.')}}
  const field=(label:string,value:string|number,commit:(s:string)=>void,number=false,displayLabel?:string)=><DraftField key={label} session={session} label={label} value={value} onCommit={commit} number={number} property displayLabel={displayLabel}/>
  const color=(label:string,value:string,commit:(s:string)=>void,displayLabel?:string)=><InspectorColorField key={label} {...{label,value,session,disabled,displayLabel}} onCommit={commit}/>
  return <section aria-label="Layer inspector" className={css.panel} data-compact={compact}>
    <header className={css.identity}><span className={css.layerIcon}><IdentityIcon size={17} strokeWidth={1.5}/></span>
      <h3 title={l.name}>{l.name}</h3><span className={css.kind}>{shapeKind??l.kind}</span></header>
    {!l.editable ? <p className={css.notice}>This layer cannot be edited visually. Use Source. {l.diagnostics.join(' ')}</p> : <>
      {l.locked && <p className={css.notice}>This layer is locked.</p>}
      <fieldset disabled={disabled}>
        {!compact && <div className={css.group}>{field('Layer name',l.name,s=>patch({name:s}))}</div>}
        {l.kind!=='audio' && <PoseFields {...props} styleFields={<>
          {shape && color('Shape fill',shape.fill,s=>patch({shapeFill:s}),'Fill')}
          {color(l.kind==='box'?'Fill':'Background',l.style[backgroundKey]??'transparent',s=>style(backgroundKey,s))}
          {l.kind==='box'&&field('Corner radius',l.style['border-radius']??'0px',s=>style('border-radius',s),false,'Radius')}
        </>}/>}
        {shape && (shape.type==='polygon'||compact) && <InspectorSection title="Shape" icon={IdentityIcon}>
          {shape.type==='polygon'&&<DraftField session={session} label="Sides" value={shape.sides} number property min={minPolygonSides} max={maxPolygonSides} step={1}
            onCommit={s=>patch({polygonSides:Number(s)})}/>}
          {compact&&color('Shape fill',shape.fill,s=>patch({shapeFill:s}),'Fill')}
        </InspectorSection>}
        {l.kind==='text' && <InspectorSection title="Typography" icon={Type}>
          {l.text===null?<p className="text-sm">Rich text: edit in Source to preserve inline markup.</p>:field('Title text',l.text,s=>patch({text:s}))}
          <div className={css.stack}>
            <DraftField label="Font size (px)" displayLabel="Size" session={session} property number after="px" value={Number.parseFloat(l.style['font-size'])||16}
              onCommit={s=>style('font-size',`${Number(s)}px`)}/>
            {color('Text color',l.style.color??'black',s=>style('color',s))}
            {!compact&&<>{field('Font family',l.style['font-family']??'sans-serif',s=>patch({fontAssetId:null,style:{'font-family':s}}))}
              {field('Font weight',l.style['font-weight']??'normal',s=>style('font-weight',s))}<CanvasPropertyRow label="Align"><div className={css.alignment}>
                <ToggleGroup type="single" size="sm" aria-label="Alignment" disabled={disabled} value={l.style['text-align']??'left'} onValueChange={value=>{if(value)choice({style:{'text-align':value}})}}>
                  {Object.entries(alignmentIcons).map(([value,Icon])=><ToggleGroupItem key={value} value={value} aria-label={`Align ${value}`} title={`Align ${value}`} data-canvas-control-action><Icon width={16} height={16} strokeWidth={1.5} aria-hidden="true"/></ToggleGroupItem>)}
                </ToggleGroup></div></CanvasPropertyRow></>}
          </div>
        </InspectorSection>}
        {!compact&&(l.kind==='image'||l.kind==='video'||svgMedia)&&<InspectorMediaFields layer={l} {...{session,patch}} choose={choice}/>}
        {!compact && <><InspectorSection title="Timing & transitions" icon={Clock} defaultOpen={false}>
          <div className={css.stack}>
            {field('Clip start (ms)',l.inMs,s=>patch({inMs:Number(s)}),true)}{field('Clip end (ms)',l.outMs,s=>patch({outMs:Number(s)}),true)}
            {field('Move clip to (ms)',l.inMs,s=>patch({inMs:Number(s),outMs:Number(s)+l.outMs-l.inMs}),true)}
            {['audio','video'].includes(l.kind)&&field('Media offset (ms)',l.mediaOffsetMs,s=>patch({mediaOffsetMs:Number(s)}),true)}
            {(['enter','exit'] as const).map(edge=><div key={edge} className="space-y-1"><Choice property label={edge==='enter'?'Entrance':'Exit'} options={transitions} value={l.attrs[`data-${edge}`]??'none'} onChange={s=>choice({[edge]:s,[`${edge}Ms`]:Number(l.attrs[`data-${edge}-ms`]??300)})}/>
              {field(`${edge==='enter'?'Entrance':'Exit'} duration (ms)`,Number(l.attrs[`data-${edge}-ms`]??0),s=>patch({[`${edge}Ms`]:Number(s)}),true)}</div>)}
          </div>
        </InspectorSection>{l.kind!=='audio'&&<InspectorSection title="Effects" icon={Sparkles} defaultOpen={false}>
          <Choice property label="Effect" options={['none','blur','shadow']} value={l.attrs['data-effect']??'none'} onChange={s=>choice({effect:s as CanvasLayerPatch['effect']})}/>
          {l.attrs['data-effect']==='blur'&&field('Blur radius',l.style['--blur']??'4px',s=>style('--blur',s))}
          {l.attrs['data-effect']==='shadow'&&<>{color('Shadow color',l.style['--shadow-color']??'black',s=>style('--shadow-color',s))}{field('Shadow blur',l.style['--shadow-blur']??'4px',s=>style('--shadow-blur',s))}</>}
        </InspectorSection>}<Keyframes {...props}/></>}
      </fieldset>
    </>}
  </section>
}