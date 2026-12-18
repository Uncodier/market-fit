import type { RecordCategory } from "../actions"
import { listCategoryAccessMembers, setCategoryMemberAccess } from "../lib/category-member-access"
import { MemberAccessDialog } from "./MemberAccessDialog"
import { useRecordShareManagerScope } from "./useRecordShareManagerScope"

type Category = Pick<RecordCategory, "id" | "site_id"> & { system_key?: string | null; deleted_at?: string | null }

export function CategoryMemberAccess({ category, grantsDisabled, className }: { category: Category; grantsDisabled?: boolean; className?: string }) {
  const scope = useRecordShareManagerScope(category.site_id)
  // A partial row (e.g. an old schema or a summary) is not a verified live native category.
  if (!scope || category.system_key !== null || category.deleted_at !== null) return null
  return <MemberAccessDialog key={`${scope}:${category.id}`} scopeKind="category" resourceId={category.id}
    list={listCategoryAccessMembers} setAccess={setCategoryMemberAccess} grantsEnabled={!grantsDisabled} className={className} />
}