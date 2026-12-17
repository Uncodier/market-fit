import { useRef, type Dispatch, type SetStateAction } from "react"
import { useOptionalPermissions } from "@/app/context/PermissionContext"
import type { RecordItem } from "../../actions"
import type { SaveRecordCategoryProperty } from "../../lib/category-property-change"
import { changeRecordCategoryProperty } from "../category-property-action"

export function useRecordCategoryPropertyChange(record: RecordItem | null, setRecord: Dispatch<SetStateAction<RecordItem | null>>): SaveRecordCategoryProperty | undefined {
  const permissions = useOptionalPermissions()
  const pending = useRef(false)
  const category = record?.category
  if (!record || !category || category.id !== record.category_id || category.site_id !== record.site_id ||
    permissions?.siteId !== record.site_id || permissions.capabilities?.update !== true || permissions.verificationIssue) return undefined

  return async change => {
    if (pending.current) throw new Error("Another category change is being saved.")
    pending.current = true
    try {
      const result = await changeRecordCategoryProperty(record.id, category.id, category.updated_at, change)
      if ("error" in result) throw new Error(result.error)
      setRecord(current => current?.id === record.id && current.site_id === result.category.site_id && current.category?.id === result.category.id &&
        current.category.updated_at === category.updated_at ? { ...current, category: { ...current.category, ...result.category } } : current)
    } finally {
      pending.current = false
    }
  }
}