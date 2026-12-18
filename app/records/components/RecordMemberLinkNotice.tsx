export function RecordMemberLinkNotice({ many }: { many: boolean }) {
  return <p className="text-xs text-muted-foreground">
    {many
      ? "These links do not grant record access. To let someone read just this document, ask a workspace owner or admin to use Share record."
      : "A single member link counts as an assignment for members who can only see assigned records. Other access restrictions still apply."}
  </p>
}