import { useLayoutEffect, useRef, useState } from "react"
import { Button } from "@/app/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/app/components/ui/dialog"
import { Users } from "@/app/components/ui/icons"
import { useLocalization } from "@/app/context/LocalizationContext"
import { useOptionalSite } from "@/app/context/SiteContext"
import { useWorkspaceAccessSnapshot } from "@/app/context/WorkspaceAccessSnapshot"
import type { RecordItem } from "@/app/records/actions"
import { listRecordAccessMembers, setRecordMemberAccess, type RecordAccessMember } from "@/app/records/lib/record-member-access"
import { isAdminScreenRole } from "@/lib/auth/screen-access"
import { isRealSiteId } from "@/lib/demo-utils"

type AccessRecord = Pick<RecordItem, "id" | "site_id" | "record_can_edit" | "source_type" | "source_id">

export function RecordMemberAccess({ record, documentSettled }: { record: AccessRecord; documentSettled: boolean }) {
  const site = useOptionalSite()
  const scope = useWorkspaceAccessSnapshot()
  if (record.record_can_edit !== true || record.source_type !== null || record.source_id !== null || !isRealSiteId(record.site_id) ||
    site?.isLoading || site?.error || site?.workspaceAccessLost || site?.currentSite?.id !== record.site_id || !scope?.actor || scope.siteId !== record.site_id ||
    scope.read?.status !== "ready" || scope.read.locationRestricted || scope.read.blockedScreens.includes("records") ||
    !isAdminScreenRole(scope.read.role)) return null

  // Even two managers on the same site must never share a roster or a pending request.
  return <MemberAccessDialog key={`${scope.actor}:${record.site_id}:${record.id}`} recordId={record.id} documentSettled={documentSettled === true} />
}

type Roster = { status: "loading" } | { status: "error"; cause: "read" | "write" } | { status: "ready"; members: RecordAccessMember[] }

function MemberAccessDialog({ recordId, documentSettled }: { recordId: string; documentSettled: boolean }) {
  const { t } = useLocalization()
  const [open, setOpen] = useState(false)
  const [roster, setRoster] = useState<Roster>({ status: "loading" })
  const [saving, setSaving] = useState(false)
  const generation = useRef(0)
  const writing = useRef(false)
  useLayoutEffect(() => () => { generation.current++ }, [])

  async function read(request: number) {
    try {
      const members = await listRecordAccessMembers(recordId)
      if (generation.current === request) setRoster({ status: "ready", members })
    } catch {
      if (generation.current === request) setRoster({ status: "error", cause: "read" })
    }
  }

  function reload() {
    setRoster({ status: "loading" })
    void read(++generation.current)
  }

  function changeOpen(next: boolean) {
    if (writing.current) return
    setOpen(next)
    if (next) reload()
    else {
      generation.current++
      setRoster({ status: "loading" })
    }
  }

  async function change(member: RecordAccessMember) {
    if (writing.current || (!member.explicit_access && (!documentSettled || !member.can_grant))) return
    const request = ++generation.current
    writing.current = true
    setSaving(true)
    try {
      await setRecordMemberAccess(recordId, member.member_id, member.binding, member.acl_revision, !member.explicit_access)
      // Re-read both access sources. Removing a share need not remove inherited access.
      if (generation.current === request) await read(request)
    } catch {
      if (generation.current === request) setRoster({ status: "error", cause: "write" })
    } finally {
      if (generation.current === request) {
        writing.current = false
        setSaving(false)
      }
    }
  }

  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild><Button variant="ghost" type="button">
      <Users aria-hidden />{t("records.access.shareRecord")}
    </Button></DialogTrigger>
    <DialogContent busy={saving}>
      <DialogHeader>
        <DialogTitle>{t("records.access.shareRecord")}</DialogTitle>
        <DialogDescription>{t("records.access.description")}</DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-2">
        {!documentSettled && <p className="text-sm text-muted-foreground" role="status">{t("records.access.saveFirst")}</p>}
        {roster.status === "loading" && <p className="text-sm text-muted-foreground" role="status">{t("records.access.loading")}</p>}
        {roster.status === "error" && <>
          <p role="alert" className="text-sm text-destructive">{t(roster.cause === "read" ? "records.access.loadFailed" : "records.access.changeFailed")}</p>
          <Button variant="outline" type="button" onClick={reload}>{t("records.access.reload")}</Button>
        </>}
        {roster.status === "ready" && <>
          {saving && <p className="text-sm text-muted-foreground" role="status">{t("records.access.updating")}</p>}
          {roster.members.length === 0 ? <p className="text-sm text-muted-foreground" role="status">{t("records.access.empty")}</p>
            : <ul className="divide-y" aria-busy={saving}>{roster.members.map(member => <li key={member.member_id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div className="min-w-0 flex-1 basis-36">
                <p className="text-sm font-medium">{member.display_name}</p>
                <p className="text-xs text-muted-foreground">
                  {member.explicit_access && <span className="block">{t("records.access.direct")}</span>}
                  {member.inherited_access && <span className="block">{t("records.access.inherited")}</span>}
                  {!member.explicit_access && !member.inherited_access && t("records.access.notShared")}
                </p>
              </div>
              {(member.explicit_access || (member.can_grant && !member.inherited_access)) && <Button variant="outline" type="button" size="sm"
                className="min-h-11 max-w-full whitespace-normal" disabled={saving || (!member.explicit_access && !documentSettled)} onClick={() => void change(member)}>
                {t(member.explicit_access ? "records.access.remove" : "records.access.grant")}<span className="sr-only"> {member.display_name}</span>
              </Button>}
            </li>)}</ul>}
        </>}
      </DialogBody>
    </DialogContent>
  </Dialog>
}