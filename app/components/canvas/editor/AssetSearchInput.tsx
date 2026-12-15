import type { InputProps } from '@/app/components/ui/input'
import { Input } from '@/app/components/ui/input'

export function AssetSearchInput(props: Pick<InputProps, 'value' | 'onChange' | 'type'>) {
  return <div className="relative w-full">
    <Input {...props} data-canvas-asset-search aria-label="Find assets" aria-keyshortcuts="Meta+K Control+K"
      placeholder="Find assets…" maxLength={200} className={props.value ? undefined : 'sm:pr-24'} />
    {!props.value && <kbd aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 select-none rounded border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground sm:block">⌘K / Ctrl+K</kbd>}
  </div>
}