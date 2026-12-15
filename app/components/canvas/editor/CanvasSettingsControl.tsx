import { useId, useState, type CSSProperties } from 'react'
import { Button } from '@/app/components/ui/button'
import { DialogBody, DialogFooter, DialogHeader } from '@/app/components/ui/dialog'
import { Input } from '@/app/components/ui/input'
import { Maximize, Speaker } from '@/app/components/ui/icons'
import { Popover, PopoverTrigger } from '@/app/components/ui/popover'
import { editCanvasSettings, parseCanvasDocument, type CanvasDocument, type CanvasSettings } from '@/lib/canvas/document'
import type { CanvasDraftSession } from './draft-session'
import { CanvasField } from './CanvasField'
import { CanvasOverlayButton, CanvasPopoverContent } from './CanvasOverlay'
import fields from './canvas-fields.module.css'

const sizeFields = [
  ['width', 'Canvas width (px)'], ['height', 'Canvas height (px)'],
] as const
const fadeFields = [
  ['audioFadeInMs', 'Fade in (ms)'], ['audioFadeOutMs', 'Fade out (ms)'],
] as const
const audioFields = [['masterVolume', 'Master volume (%)'], ...fadeFields] as const
type Section = 'size' | 'audio'
const sections = {
  size: { title: 'Canvas size', description: 'Crop from the top-left without moving or resizing layers.', icon: Maximize },
  audio: { title: 'Master audio', description: 'Adjust the sound of all audio and video tracks.', icon: Speaker },
}

type Props = { doc: CanvasDocument; session: CanvasDraftSession; blocked: boolean }

export function CanvasSettingsControl(props: Props) {
  return <div role="group" aria-label="Document settings" className="flex items-center gap-1">
    <SettingsCard {...props} section="size" />
    <SettingsCard {...props} section="audio" />
  </div>
}

function SettingsCard({ doc, session, blocked, section }: Props & { section: Section }) {
  const [open, setOpen] = useState(false), [opening, setOpening] = useState(0)
  const { title, icon: Icon } = sections[section]
  return <Popover open={open && !blocked} onOpenChange={next => {
    setOpen(next)
    if (next) setOpening(n => n + 1)
  }}>
    <PopoverTrigger asChild>
      <Button type="button" variant="outline" size="icon" className="!h-8 !w-8" aria-label={title} title={title} disabled={blocked}>
        <Icon size={18} strokeWidth={1.5} />
      </Button>
    </PopoverTrigger>
    <CanvasPopoverContent align="end" aria-label={title}>
      <SettingsForm key={opening} doc={doc} session={session} section={section} onClose={() => setOpen(false)} />
    </CanvasPopoverContent>
  </Popover>
}

function SettingsForm({ doc, session, section, onClose }: { doc: CanvasDocument; session: CanvasDraftSession; section: Section; onClose: () => void }) {
  const [initial] = useState(doc), [error, setError] = useState(''), [volume, setVolume] = useState(initial.masterVolume)
  const volumeId = useId()
  const canEdit = session.editable && doc.managed
  const { title, description, icon: Icon } = sections[section]
  const field = ([key, label]: readonly [keyof CanvasSettings, string], min: number, max: number) =>
    <CanvasField key={key} label={label}>{control => <Input {...control} name={key} type="number" min={min} max={max} step={1} required defaultValue={initial[key]} />}</CanvasField>

  return <form onSubmit={event => {
    event.preventDefault()
    if (!canEdit) return
    try {
      const values = new FormData(event.currentTarget), patch: Partial<CanvasSettings> = {}
      session.commitBuffer()
      const source = session.getState().source
      const current = source === doc.source ? doc : parseCanvasDocument(source)
      for (const [key] of section === 'size' ? sizeFields : audioFields) {
        const value = Number(values.get(key))
        if (value !== initial[key]) patch[key] = value
      }
      session.edit(editCanvasSettings(current, patch), source)
      onClose()
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not update Canvas settings.') }
  }}>
    <DialogHeader className="pr-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold"><Icon size={18} strokeWidth={1.5} />{title}</h3>
      <p className="text-xs text-muted-foreground">{description}</p>
    </DialogHeader>
    <DialogBody className="space-y-3">
      {!canEdit && <p className="text-xs text-muted-foreground">{doc.managed ? 'This revision is read-only.' : 'This document has no managed stage. Edit it in Source.'}</p>}
      <fieldset disabled={!canEdit} className="grid grid-cols-2 gap-3">
        {section === 'size' ? sizeFields.map(item => field(item, 1, 16384)) : <>
          <div className="col-span-2 space-y-1">
            <div className="flex items-center justify-between gap-2 text-sm">
              <label htmlFor={volumeId}>Master volume</label>
              <span aria-hidden="true" className="font-medium tabular-nums">{volume}%</span>
            </div>
            <input id={volumeId} name="masterVolume" type="range" min={0} max={100} step={1} value={volume}
              aria-valuetext={`${volume}%`} onChange={event => setVolume(event.currentTarget.valueAsNumber)}
              className={fields.range} style={{'--range-progress':`${volume}%`} as CSSProperties} />
          </div>
          {fadeFields.map(item => field(item, 0, doc.durationMs))}
        </>}
      </fieldset>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </DialogBody>
    <DialogFooter>
      <CanvasOverlayButton type="button" onClick={onClose}>{canEdit ? 'Cancel' : 'Close'}</CanvasOverlayButton>
      {canEdit && <CanvasOverlayButton type="submit">Apply settings</CanvasOverlayButton>}
    </DialogFooter>
  </form>
}