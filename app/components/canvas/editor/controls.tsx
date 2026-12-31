import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { Button, type ButtonProps } from '@/app/components/ui/button'
import { ToolbarIconButton } from '@/app/components/ui/toolbar-icon-button'
import { Input } from '@/app/components/ui/input'
import { Textarea } from '@/app/components/ui/textarea'
import { CanvasField } from './CanvasField'
import type { CanvasDraftSession, FieldBuffer } from './draft-session'

export function Action(props: ButtonProps) { return <Button type="button" size="sm" variant="outline" {...props} /> }
export function IconAction(props: ComponentProps<typeof ToolbarIconButton>) {
  return <ToolbarIconButton data-canvas-control-action className="size-8" {...props} />
}
export function Choice({ label, value, options, onChange, disabled, property }: {
  label: string; value: string; options: readonly (string | {value:string; label:string})[]; onChange: (s: string) => void; disabled?: boolean; property?: boolean
}) {
  return <CanvasField label={label} property={property}>{control => <select {...control} value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>
    {options.map(option => typeof option === 'string' ? <option key={option}>{option}</option>
      : <option key={option.value} value={option.value}>{option.label}</option>)}
  </select>}</CanvasField>
}

/** Input is a transient composition buffer. Blur, Enter and the host's flush barrier all
 * commit the same value against its original source. Escape cancels only this field. */
export function DraftField({ session, value, label, onCommit, number, min, max, step, multiline, autoFocus, className, onDone, readOnly, onRange, before, after, hideLabel, property, displayLabel }: {
  session: CanvasDraftSession; value: string | number; label: string; onCommit: (value: string, origin: HTMLInputElement | HTMLTextAreaElement) => void;
  number?: boolean; min?: number; max?: number; step?: number; multiline?: boolean; autoFocus?: boolean; className?: string; onDone?: () => void; readOnly?: boolean;
  onRange?: (range: {start:number;end:number})=>void; before?: ReactNode; after?: ReactNode; hideLabel?: boolean; property?: boolean; displayLabel?: string;
}) {
  const [draft, setDraft] = useState<string|null>(null), [error, setError] = useState('')
  const buffer = useRef<FieldBuffer | undefined>(undefined)
  useEffect(() => () => { if (buffer.current) session.clearBuffer(buffer.current) }, [session])
  function finish(cancel: boolean) {
    const b = buffer.current
    if (b) { try { if(cancel)b.cancel();else b.apply(); session.clearBuffer(b) } catch { return } }
    onDone?.()
  }
  const props = { value: draft??String(value), readOnly, autoFocus, className,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const origin = e.currentTarget, next = origin.value; setDraft(next); setError('')
      if (buffer.current) session.clearBuffer(buffer.current)
      const b: FieldBuffer = { apply() {
        try {
          if (number && (!next.trim() || !Number.isFinite(Number(next)))) throw new Error('Enter a finite number.')
          if (String(value) !== next) onCommit(next,origin)
          buffer.current = undefined; setDraft(null); setError('')
        } catch (err) { const msg = err instanceof Error ? err.message : 'Could not apply this field.'; setError(msg); throw err }
      }, cancel() { buffer.current = undefined; setDraft(null); setError('') } }
      buffer.current = b; session.setBuffer(b)
    }, onBlur: () => finish(false),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' && (!multiline || e.ctrlKey || e.metaKey)) {
        e.preventDefault(); e.stopPropagation(); finish(e.key === 'Escape')
      }
    },
  }
  return <CanvasField {...{label, before, after, error, hideLabel, property, displayLabel}}>{control => multiline
    ? <Textarea {...props} {...control} spellCheck={false} onSelect={e => onRange?.({start:e.currentTarget.selectionStart,end:e.currentTarget.selectionEnd})} />
    : <Input {...props} {...control} type={number ? 'number' : 'text'} min={min} max={max} step={number ? step ?? 'any' : undefined} />
  }</CanvasField>
}