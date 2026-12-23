import { Button } from '../ui/button'

interface AddonQuantityProps {
  value: number
  min: number
  max: number
  disabled: boolean
  removeLabel: string
  countLabel: string
  addLabel: string
  onChange: (count: number) => void
}

export function AddonQuantity({ value, min, max, disabled, removeLabel, countLabel, addLabel, onChange }: AddonQuantityProps) {
  return <div className="flex w-fit shrink-0 items-center gap-1 rounded-full border p-1">
    <Button type="button" variant="outline" aria-label={removeLabel} size="icon" className="h-9 w-9"
      disabled={disabled || value <= min || value === 0} onClick={() => onChange(value - 1)}>−</Button>
    <span className="min-w-10 text-center text-sm font-semibold tabular-nums" aria-label={countLabel}>{value}</span>
    <Button type="button" variant="outline" aria-label={addLabel} size="icon" className="h-9 w-9"
      disabled={disabled || value >= max} onClick={() => onChange(value + 1)}>+</Button>
  </div>
}