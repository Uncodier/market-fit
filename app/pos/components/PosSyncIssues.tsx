"use client";

import { useEffect, useRef, useState } from "react";
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/app/components/ui/dialog";
import { Button } from "@/app/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/app/components/ui/toggle-group";
import { listOutbox } from "../local/outbox";
import { drainPosOutbox, subscribePosSync } from "../local/sync-engine";
import { isRecoveringCheckout, needsSyncAttention } from "../local/reported-sync-failure";
import type { PosOutboxRow } from "../local/types";
import { waitForSyncDialog } from "./sync-dialog-wait";
import { SyncCaseRow } from "./SyncCaseRow";
import { useSyncNotice } from "./useSyncNotice";

type Props = {
  siteId?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  t: (key: string) => string;
  onReviewOrder?: (orderId: string | undefined, rowId?: string) => void;
};

export function PosSyncIssues(props: Props) {
  return props.open ? <QueueSession key={props.siteId} {...props} /> : null;
}

function QueueSession({ siteId, onOpenChange, t, onReviewOrder }: Props) {
  const [rows, setRows] = useState<PosOutboxRow[]>([]);
  const [filter, setFilter] = useState<"all" | "attention" | "recovering">("all");
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(!!siteId);
  const [listError, setListError] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string>();
  const [notice, setNotice] = useSyncNotice();
  const initialFilter = useRef(true);
  const session = useRef({ active: false, retry: false });
  const refresh = (message?: string, temporary = false) => {
    if (!session.current.active) return;
    setNotice(message, temporary);
    setRevision(n => n + 1);
  };
  useEffect(() => {
    if (!siteId) return;
    const current = { active: true, retry: false };
    session.current = current;
    const unsubscribe = subscribePosSync(() => { if (current.active) setRevision(n => n + 1); }, siteId);
    return () => { current.active = false; unsubscribe(); };
  }, [siteId]);
  useEffect(() => {
    if (!siteId) return;
    let active = true;
    void waitForSyncDialog(listOutbox(siteId), "Queue loading timed out.").then(data => {
      if (!active) return;
      const scoped = data.filter(row => row.siteId === siteId);
      if (initialFilter.current) {
        initialFilter.current = false;
        if (scoped.some(needsSyncAttention) && scoped.some(row => !needsSyncAttention(row))) setFilter("attention");
      }
      setRows(scoped.sort((a, b) => Number(needsSyncAttention(b)) - Number(needsSyncAttention(a)) || Date.parse(b.createdAt) - Date.parse(a.createdAt)));
      setListError(false);
    }).catch(() => { if (active) setListError(true); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [siteId, revision]);
  async function retry() {
    const current = session.current;
    if (!siteId || !current.active || current.retry) return;
    current.retry = true;
    setRetrying(true); setRetryError(undefined); setNotice(undefined);
    try {
      await waitForSyncDialog(drainPosOutbox(siteId), "The operation is still unconfirmed. Check again later.");
      if (current.active) refresh();
    } catch (e) {
      if (current.active) setRetryError(`Unable to retry sync. Try again. ${e instanceof Error ? e.message : ""}`);
    } finally {
      current.retry = false;
      if (current.active) setRetrying(false);
    }
  }
  const label = (key: string, fallback: string) => {
    const translated = t(key);
    return translated && translated !== key ? translated : fallback;
  };
  const attention = rows.filter(needsSyncAttention);
  const recovering = rows.filter(isRecoveringCheckout);
  const visible = { attention, recovering, all: rows }[filter];
  return <Dialog open onOpenChange={onOpenChange}>
    <DialogContent size="lg" className="sm:max-w-xl">
      <DialogHeader className="gap-3 px-4 py-4 pr-12 sm:pl-6">
        <DialogTitle>{label("pos.sync.queue", "Queued Operations")}</DialogTitle>
        <DialogDescription className="sr-only">Review queued sales and check payment status.</DialogDescription>
        <ToggleGroup type="single" role="radiogroup" size="sm" className="h-auto max-w-full flex-wrap justify-start self-start" aria-label="Filter queued operations"
          value={filter} onValueChange={value => { if (value === "all" || value === "attention" || value === "recovering") { setFilter(value); setNotice(undefined); } }}>
          <ToggleGroupItem value="attention">{label("pos.queue.attention", "Needs attention")} ({attention.length})</ToggleGroupItem>
          <ToggleGroupItem value="recovering">{label("pos.queue.recovering", "Recovering")} ({recovering.length})</ToggleGroupItem>
          <ToggleGroupItem value="all">{label("pos.queue.history", "History")}</ToggleGroupItem>
        </ToggleGroup>
      </DialogHeader>
      <DialogBody key={filter} className="divide-y px-4 py-1 sm:px-6">
        {listError && <div role="alert" className="space-y-2 text-sm">
          <p>Unable to load queued operations. Try refreshing the list.</p>
          <Button variant="outline" size="sm" disabled={loading} onClick={() => { setLoading(true); refresh(); }}>Refresh list</Button>
        </div>}
        {retryError && <p role="alert" className="text-sm text-destructive">{retryError}</p>}
        {loading ? <p role="status">{label("pos.queue.loading", "Loading queued operations…")}</p> : visible.length === 0 && !listError
          ? <p className="py-8 text-center text-sm text-muted-foreground">{filter === "attention" ? label("pos.queue.noAttention", "No operations need attention") :
            filter === "recovering" ? label("pos.queue.noRecovery", "No operations recovering") : label("pos.sync.emptyQueue", "No queued operations")}</p>
          : visible.map(row => <SyncCaseRow key={row.id} row={row} refresh={refresh} label={label}
            onReview={onReviewOrder && ((id, rowId) => {
              if (!session.current.active || !siteId) return;
              onOpenChange(false); onReviewOrder(id, rowId);
            })} />)}
      </DialogBody>
      <DialogFooter className="flex-row flex-wrap items-center justify-end px-3 py-3 sm:px-5">
        {notice && <p role="status" className="min-w-0 flex-auto basis-full text-sm sm:flex-1">{notice}</p>}
        <Button variant="ghost" size="sm" disabled={!siteId || retrying || loading} onClick={() => void retry()}>
          {retrying ? label("pos.queue.retrying", "Retrying sync…") : label("pos.sync.retry", "Retry sync")}</Button>
        <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>{label("pos.queue.close", "Close queue")}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}