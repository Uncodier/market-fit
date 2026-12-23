import { useLayoutEffect, useRef, useState } from "react"
import { Button } from "@/app/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/app/components/ui/dialog"
import { Users } from "@/app/components/ui/icons"
import { useLocalization } from "@/app/context/LocalizationContext"
import type { AccessMember } from "../lib/member-access-roster"

type Props = {
  scopeKind: "record" | "category"
  resourceId: string
  list: (id: string, signal: AbortSignal) => Promise<AccessMember[]>
  setAccess: (id: string, memberId: string, binding: string, revision: number, granted: boolean) => Promise<void>
  grantsEnabled?: boolean
  className?: string
}
type Roster = { status: "loading" } | { status: "error"; cause: "read" | "write" } | { status: "ready"; members: AccessMember[] }

/** Key this dialog by actor, workspace and resource. Never persist a manager's roster. */
export function MemberAccessDialog({ scopeKind, resourceId, list, setAccess, grantsEnabled = true, className }: Props) {
  const { t } = useLocalization()
  const [open, setOpen] = useState(false)
  const [roster, setRoster] = useState<Roster>({ status: "loading" })
  const [saving, setSaving] = useState(false)
  const writing = useRef(false)
  const session = useRef<AbortController | null>(null)
  useLayoutEffect(() => () => session.current?.abort(), [])

  async function read(signal: AbortSignal) {
    try {
      const members = await list(resourceId, signal)
      if (!signal.aborted) setRoster({ status: "ready", members })
    } catch {
      if (!signal.aborted) setRoster({ status: "error", cause: "read" })
    }
  }
  function reload() {
    session.current?.abort()
    session.current = new AbortController()
    setRoster({ status: "loading" })
    void read(session.current.signal)
  }
  function changeOpen(next: boolean) {
    if (writing.current) return
    setOpen(next)
    if (next) reload()
    else {
      session.current?.abort()
      setRoster({ status: "loading" })
    }
  }
  async function change(member: AccessMember) {
    const signal = session.current?.signal
    if (!signal || signal.aborted || writing.current || (!member.explicit_access && (!grantsEnabled || !member.can_grant))) return
    writing.current = true
    setSaving(true)
    try {
      await setAccess(resourceId, member.member_id, member.binding, member.acl_revision, !member.explicit_access)
      // Recheck both access sources. A successful direct revoke does not remove inherited rights.
      if (!signal.aborted) await read(signal)
    } catch {
      if (!signal.aborted) setRoster({ status: "error", cause: "write" })
    } finally {
      if (!signal.aborted) {
        writing.current = false
        setSaving(false)
      }
    }
  }

  const category = scopeKind === "category"
  const title = t(category ? "records.access.shareCategory" : "records.access.shareRecord")
  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild><Button type="button" variant="ghost" size={category ? "sm" : "default"} className={className}>
      <Users aria-hidden size={category ? 15 : undefined} />{title}
    </Button></DialogTrigger>
    <DialogContent busy={saving}>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{t(category ? "records.access.categoryDescription" : "records.access.description")}</DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-2">
        {!grantsEnabled && <p className="text-sm text-muted-foreground" role="status">{t("records.access.saveFirst")}</p>}
        {roster.status === "loading" && <p className="text-sm text-muted-foreground" role="status">{t("records.access.loading")}</p>}
        {roster.status === "error" && <p role="alert" className="text-sm text-destructive">
          {t(roster.cause === "read" ? "records.access.loadFailed" : "records.access.changeFailed")}
        </p>}
        {roster.status === "ready" && <>
          {saving && <p className="text-sm text-muted-foreground" role="status">{t("records.access.updating")}</p>}
          {roster.members.length === 0 ? <p className="text-sm text-muted-foreground" role="status">{t("records.access.empty")}</p>
            : <ul className="divide-y" aria-busy={saving}>{roster.members.map(member => <li key={member.member_id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div className="min-w-0 flex-1 basis-36">
                <p className="text-sm font-medium">{member.display_name}</p>
                <p className="text-xs text-muted-foreground">
                  {member.explicit_access && <span className="block">{t("records.access.direct")}</span>}
                  {member.inherited_access && <span className="block">{t(category ? "records.access.categoryInherited" : "records.access.inherited")}</span>}
                  {!member.explicit_access && !member.inherited_access && t("records.access.notShared")}
                </p>
              </div>
              {(member.explicit_access || (member.can_grant && !member.inherited_access)) && <Button variant="outline" type="button" size="sm" data-permission="update"
                className="min-h-11 max-w-full whitespace-normal" disabled={saving || (!member.explicit_access && !grantsEnabled)} onClick={() => void change(member)}>
                {t(member.explicit_access ? (category ? "records.access.removeDirect" : "records.access.remove") : "records.access.grant")}<span className="sr-only"> {member.display_name}</span>
              </Button>}
            </li>)}</ul>}
        </>}
        {(roster.status === "error" || (roster.status === "ready" && roster.members.length === 0)) &&
          <Button variant="outline" type="button" disabled={saving} onClick={reload}>{t("records.access.reload")}</Button>}
      </DialogBody>
    </DialogContent>
  </Dialog>
}