import { useId, useMemo } from "react"
import { Label } from "@/app/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/components/ui/select"
import type { RecordCategory } from "../actions"
import { isValidSidebarParent } from "../lib/sidebar-category-order"

interface Props {
  category?: RecordCategory | null
  categories: RecordCategory[]
  value: string
  onChange: (id: string) => void
}

export function RecordParentCategorySelect({ category, categories, value, onChange }: Props) {
  const id = useId()
  const candidates = useMemo(() => {
    if (!category) return categories
    const byId = new Map(categories.map(row => [row.id, row]))
    return categories.filter(row => isValidSidebarParent(byId, category, row))
  }, [categories, category])
  if (!categories.length) return null
  return <div className="space-y-2">
    <Label htmlFor={id}>Parent Category</Label>
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id}><SelectValue placeholder="Select a parent category" /></SelectTrigger>
      <SelectContent>
        <SelectItem value="none">None (Root Category)</SelectItem>
        {candidates.map(row => <SelectItem key={row.id} value={row.id}>{row.name}</SelectItem>)}
      </SelectContent>
    </Select>
  </div>
}