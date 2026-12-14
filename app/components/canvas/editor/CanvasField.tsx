import { useId, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import css from './canvas-fields.module.css'

export function CanvasPropertyRow({ label, children }: {label: string; children: ReactNode}) {
  const id = useId()
  return <div role="group" aria-labelledby={id} className={css.property}>
    <span id={id} className={css.label}>{label}</span>
    {children}
  </div>
}

export function CanvasField({ label, before, after, error, hideLabel, property, displayLabel, children }: {
  label: string; before?: ReactNode; after?: ReactNode; error?: string; hideLabel?: boolean; property?: boolean; displayLabel?: string;
  children: (props: {id: string; 'data-canvas-control': ''; 'aria-label'?: string; 'aria-invalid'?: true; 'aria-describedby'?: string}) => ReactNode;
}) {
  const id = useId()
  const errorId = error ? `${id}-error` : undefined
  return <div className={cn(css.field, property && css.property)}>
    <label htmlFor={id} className={hideLabel ? 'sr-only' : css.label}>{displayLabel ?? label}</label>
    <div className={css.well} data-before={!!before || undefined} data-after={!!after || undefined}>
      {before}
      {children({id, 'data-canvas-control':'', 'aria-label':displayLabel && displayLabel !== label ? label : undefined,
        'aria-invalid':error ? true : undefined, 'aria-describedby':errorId})}
      {after && <span className={css.unit} aria-hidden="true">{after}</span>}
    </div>
    {error && <p id={errorId} role="alert" className={css.error}>{error}</p>}
  </div>
}