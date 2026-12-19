"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import { cancelPosCheckout } from "../local/cancel-checkout";
import { waitForSyncDialog } from "./sync-dialog-wait";
import type { PosCheckoutRecovery } from "../checkout-recovery-types";

type Props = {
  siteId: string; rowId: string; onResolved: (outcome: PosCheckoutRecovery) => void; disabled?: boolean;
  onEditing?: (editing: boolean) => void;
};

export function CancelCheckoutOperation(props: Props) {
  // Confirmation and any in-flight response belong only to this attempt.
  return <CancelAttempt key={JSON.stringify([props.siteId, props.rowId])} {...props} />;
}

function CancelAttempt({ siteId, rowId, onResolved, disabled = false, onEditing }: Props) {
  const reasonId = useId();
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sessionRef = useRef({ active: true, busy: false });
  useEffect(() => {
    const session = { active: true, busy: false };
    sessionRef.current = session;
    return () => { session.active = false; };
  }, [siteId, rowId]);
  async function cancel() {
    const session = sessionRef.current;
    if (disabled || !session.active || session.busy || !reason.trim()) return;
    session.busy = true;
    setBusy(true);
    setError(null);
    try {
      const outcome = await waitForSyncDialog(cancelPosCheckout(siteId, rowId, reason),
        "Cancellation is not confirmed yet. Check payment status before collecting again.");
      if (!session.active) return;
      setConfirming(false);
      onEditing?.(false);
      onResolved(outcome);
    } catch (failure) {
      if (session.active) setError(failure instanceof Error ? failure.message : "Unable to confirm cancellation. Check payment status.");
    } finally {
      if (session.active) { session.busy = false; setBusy(false); }
    }
  }
  return <section className={confirming ? "w-full space-y-2 rounded-lg border bg-muted/30 p-3" : ""} aria-label="Cancel queued operation">
    {!confirming ? <Button size="sm" variant="ghost" disabled={disabled} onClick={() => { setConfirming(true); onEditing?.(true); }}>Cancel operation</Button> : <>
      <p className="text-sm">Cancel only this attempt. This keeps the order and does not refund money.</p>
      <Label htmlFor={reasonId}>Cancellation reason</Label>
      <Input autoFocus id={reasonId} value={reason} maxLength={500} required placeholder="Why are you cancelling?"
        disabled={busy} onChange={(event) => setReason(event.target.value)} />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="destructive" data-permission="update" disabled={disabled || busy || !reason.trim()} onClick={() => { void cancel(); }}>
          {busy ? "Cancelling operation…" : "Confirm cancellation"}
        </Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => { setConfirming(false); onEditing?.(false); setError(null); }}>Keep operation</Button>
      </div>
    </>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </section>;
}