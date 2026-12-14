export function RecordMemberLinkNotice({ many }: { many: boolean }) {
  return <p className="text-xs text-muted-foreground">
    {many
      ? "These links do not grant record access. Members who can only see assigned records need a separate assignment."
      : "A single member link counts as an assignment for members who can only see assigned records. Other access restrictions still apply."}
  </p>
}