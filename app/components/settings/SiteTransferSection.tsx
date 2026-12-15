"use client"

import { useId, useRef, useState, type FormEvent } from "react"
import { toast } from "sonner"
import { useSite } from "@/app/context/SiteContext"
import { useAuth } from "@/app/hooks/use-auth"
import { z } from "zod"
import { postConfirmedSiteAction } from "@/lib/sites/confirmed-site-action"
import { usePendingOwnershipInvitation } from "./use-pending-ownership-invitation"
import { Button } from "@/app/components/ui/button"
import { Input } from "@/app/components/ui/input"
import { Label } from "@/app/components/ui/label"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogForm,
  DialogHeader, DialogTitle, DialogTrigger } from "@/app/components/ui/dialog"
import { SectionCard, SectionCardContent, SectionCardDescription, SectionCardHeader,
  SectionCardTitle } from "@/app/components/ui/section-card"

const transferError = "The transfer could not be confirmed. Refresh the workspace and check its owner before retrying."
const address = z.string().trim().email().max(254).toLowerCase()
const transferOutcome = z.discriminatedUnion("status", [
  z.object({ success: z.literal(true), status: z.literal("invited") }).strict(),
  z.object({ success: z.literal(true), status: z.literal("transferred"), newOwnerId: z.string().uuid() }).strict(),
])

export function SiteTransferSection({ siteId }: { siteId?: string }) {
  const { currentSite, isLoading, ownershipTransferred } = useSite()
  const { user, isLoading: authLoading } = useAuth()
  if (isLoading || authLoading || !user || !currentSite || siteId !== currentSite.id ||
    currentSite.user_id !== user.id) return null

  return (
    <SectionCard id="site-ownership">
      <SectionCardHeader>
        <SectionCardTitle>Site ownership</SectionCardTitle>
        <SectionCardDescription>Enter an email address to transfer this site. The recipient does not need to be a team member.</SectionCardDescription>
      </SectionCardHeader>
      <SectionCardContent>
        <TransferDialog key={`${siteId}:${user.id}`} siteId={siteId} siteName={currentSite.name}
          onTransferred={newOwnerId => ownershipTransferred(siteId, user.id, newOwnerId)} />
      </SectionCardContent>
    </SectionCard>
  )
}

function TransferDialog({ siteId, siteName, onTransferred }: {
  siteId: string; siteName: string; onTransferred: (id: string) => void
}) {
  const [mode, setMode] = useState<"transfer" | "cancel" | null>(null)
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [busy, setBusy] = useState(false)
  const { hasPendingInvitation, clearPendingInvitation } = usePendingOwnershipInvitation(siteId, busy)
  const inFlight = useRef(false)
  const emailInput = useId(), passwordInput = useId()
  const cancel = mode === "cancel"
  const recipient = address.safeParse(email)
  const allowed = Boolean(mode && password && (cancel ? hasPendingInvitation : recipient.success))

  function show(next: typeof mode) {
    if (inFlight.current) return
    setEmail(""); setPassword(""); setError(""); setMode(next)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); event.stopPropagation()
    if (inFlight.current || !allowed) return
    inFlight.current = true
    setBusy(true); setError("")
    try {
      if (cancel) {
        await postConfirmedSiteAction("/api/sites/transfer-ownership/cancel", { siteId, password }, "Unable to confirm cancellation. Please try again.")
        clearPendingInvitation()
        setNotice("There is no pending ownership invitation for this site.")
      } else if (recipient.success) {
        const response = await postConfirmedSiteAction("/api/sites/transfer-ownership", { siteId, email: recipient.data, password }, transferError)
        const result = transferOutcome.safeParse(response)
        if (!result.success) throw new Error(transferError)
        if (result.data.status === "transferred") {
          clearPendingInvitation()
          toast.success(`Ownership of ${siteName} transferred to ${recipient.data}. You are now an admin.`)
          onTransferred(result.data.newOwnerId)
        } else {
          setNotice(`Invitation sent to ${recipient.data}. You remain the owner until they accept.`)
        }
      }
      setMode(null); setEmail("")
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : transferError)
    } finally {
      setPassword(""); inFlight.current = false; setBusy(false)
    }
  }

  return (
    <Dialog open={mode !== null} onOpenChange={open => { if (!open) show(null) }}>
      <div className="flex flex-wrap gap-2">
        <DialogTrigger asChild><Button type="button" variant="outline" onClick={() => show("transfer")}>Transfer ownership</Button></DialogTrigger>
        {hasPendingInvitation && <Button type="button" variant="ghost" onClick={() => show("cancel")}>Cancel pending invitation</Button>}
      </div>
      {notice && <p role="status" className="mt-2 text-sm">{notice}</p>}
      <DialogContent size="sm" busy={busy} showClose={!busy}>
        <DialogForm onSubmit={submit} aria-busy={busy}>
          <DialogHeader>
            <DialogTitle>{cancel ? "Cancel pending invitation" : "Transfer ownership"}</DialogTitle>
            <DialogDescription>{cancel ? `Revoke any outstanding ownership invitation for “${siteName}”. This cannot undo a completed transfer.` :
              `Transfer “${siteName}” to a verified Makinari account immediately, or invite the recipient to verify their email and accept. When the transfer completes, you become an admin.`}</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            {!cancel && <div className="space-y-2">
              <Label htmlFor={emailInput}>New owner&apos;s email</Label>
              <Input id={emailInput} type="email" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={254} required value={email}
                disabled={busy} onChange={event => setEmail(event.target.value)} />
              <p className="text-xs text-muted-foreground">Check the address carefully. A new request replaces any pending invitation.</p>
            </div>}
            <div className="space-y-2">
              <Label htmlFor={passwordInput}>Account password</Label>
              <Input id={passwordInput} required type="password" autoComplete="current-password" value={password}
                onChange={event => setPassword(event.target.value)} disabled={busy} />
              <p className="text-xs text-muted-foreground">{!cancel && recipient.success ? `Confirm the transfer to ${recipient.data} with your password.` : "Your password is used only to confirm this request."}</p>
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            {cancel && !busy && !hasPendingInvitation && <p role="status" className="text-sm">No active invitation could be confirmed.</p>}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => show(null)}>Dismiss</Button>
            <Button type="submit" variant="destructive" disabled={busy || !allowed}>
              {busy ? "Confirming…" : cancel ? "Revoke invitation" : "Confirm transfer"}
            </Button>
          </DialogFooter>
        </DialogForm>
      </DialogContent>
    </Dialog>
  )
}
