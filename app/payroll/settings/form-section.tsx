import type { ReactNode } from 'react'

/** Group related fields without creating a second form or submit boundary. */
export function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return <fieldset className="min-w-0 border-t pt-3 sm:col-span-2">
    <legend className="pr-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">{title}</legend>
    <div className="grid gap-3 sm:grid-cols-2">{children}</div>
  </fieldset>
}