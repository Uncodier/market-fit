import type { RecordItem } from "@/app/records/actions"
import { MemberAccessDialog } from "@/app/records/components/MemberAccessDialog"
import { useRecordShareManagerScope } from "@/app/records/components/useRecordShareManagerScope"
import { listRecordAccessMembers, setRecordMemberAccess } from "@/app/records/lib/record-member-access"

type AccessRecord = Pick<RecordItem, "id" | "site_id" | "record_can_edit" | "source_type" | "source_id">

export function RecordMemberAccess({ record, documentSettled }: { record: AccessRecord; documentSettled: boolean }) {
  const scope = useRecordShareManagerScope(record.site_id)
  if (!scope || record.record_can_edit !== true || record.source_type !== null || record.source_id !== null) return null
  return <MemberAccessDialog key={`${scope}:${record.id}`} scopeKind="record" resourceId={record.id}
    grantsEnabled={documentSettled} list={listRecordAccessMembers} setAccess={setRecordMemberAccess} />
}