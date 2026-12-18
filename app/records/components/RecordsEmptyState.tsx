import { Button } from "@/app/components/ui/button"
import { EmptyState } from "@/app/components/ui/empty-state"
import { ClipboardList } from "@/app/components/ui/icons"
import { useLocalization } from "@/app/context/LocalizationContext"

export function RecordsEmptyState({ filtered, category, onClear }: {
  filtered: boolean; category: boolean; onClear: () => void
}) {
  const { t } = useLocalization()
  const kind = filtered ? "filtered" : "initial"
  const title = t(`workspaceEmpty.records.${kind}.title`)
  const clearLabel = t("workspaceEmpty.records.clearFilters") || "Clear filters"
  if (category) return filtered ? <div className="mx-auto flex w-full max-w-[45rem] flex-wrap items-center gap-2 text-sm text-muted-foreground">
    <span role="status">{title || "No matching records"}</span>
    <Button variant="link" size="sm" onClick={onClear}>{clearLabel}</Button>
  </div> : null
  return <EmptyState icon={<ClipboardList />} variant="fancy" className="flex-1" title={title}
    description={t(`workspaceEmpty.records.${kind}.description`)}
    action={filtered && <Button variant="outline" onClick={onClear}>{clearLabel}</Button>} />
}