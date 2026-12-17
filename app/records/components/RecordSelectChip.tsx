import { badgeVariants } from "@/app/components/ui/badge"
import { cn } from "@/lib/utils"
import { optionColorStyle, selectOptionColor, type SelectColorSettings } from "../lib/select-option-colors"

export function RecordSelectChip({ field, value }: { field?: SelectColorSettings; value: string }) {
  const color = field && selectOptionColor(field, value)
  return <span title={value} style={optionColorStyle(color)}
    className={cn(badgeVariants({ variant: "secondary" }), "inline-block max-w-full truncate align-middle font-medium")}>{value}</span>
}

export function RecordSelectChips({ field, values }: { field: SelectColorSettings; values: string[] }) {
  return <span data-select-chips="" className="flex min-w-0 flex-wrap items-center gap-1">
    {values.map(value => <RecordSelectChip key={value} field={field} value={value} />)}
  </span>
}