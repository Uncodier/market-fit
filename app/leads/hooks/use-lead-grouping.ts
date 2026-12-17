import { useMemo } from "react"
import { useLocalization } from "@/app/context/LocalizationContext"
import { useCollectionGrouping } from "@/app/hooks/use-collection-grouping"
import { groupCollection, type GroupingField, type GroupMove } from "@/lib/collections/grouping"
import type { Lead, Segment } from "../types"

type GroupableLead = Pick<Lead, "status"> & Partial<Pick<Lead, "companies" | "segment_id" | "origin" | "language" | "address">> & {
  company?: Lead["company"] | string
}

export function useLeadGrouping<T extends GroupableLead>(rows: readonly T[], segments: readonly Segment[], nativeField: "status" | "company" | "none",
  moves?: Partial<Record<'company' | 'origin' | 'segment' | 'language', GroupMove<T>>>) {
  const { t } = useLocalization()
  const fields = useMemo<GroupingField<T>[]>(() => {
    const names = new Map(segments.map(segment => [segment.id, segment.name]))
    return [
      { value: "company", label: t("company"), move: moves?.company, getValue: lead => lead.companies?.name ||
        (typeof lead.company === "string" ? lead.company : lead.company?.name) },
      { value: "status", label: t("common.status"), getValue: lead =>
        t(`leads.tabs.${lead.status === "not_qualified" ? "notQualified" : lead.status}`) },
      { value: "origin", label: t("origin"), move: moves?.origin, getValue: lead => lead.origin },
      { value: "segment", label: t("segment"), move: moves?.segment, getValue: lead => lead.segment_id && names.get(lead.segment_id) },
      { value: "language", label: t("language"), move: moves?.language, getValue: lead => lead.language },
      { value: "country", label: t("country"), getValue: lead => lead.address?.country },
    ]
  }, [moves, segments, t])
  const { value, field, onChange, suggestions } = useCollectionGrouping(rows, fields, nativeField)
  const groups = useMemo(() => field && groupCollection(rows, field, t("collectionGrouping.missing")), [field, rows, t])
  const defaults = nativeField === "none" ? [{ value: "none", label: t("collectionGrouping.none") }] : fields.filter(f => f.value === nativeField)
  return { groups, field, selector: { value, onChange, defaults, suggestions } }
}