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
  const [notice, setNotice] = useState<string>();
  const session = useRef({ active: false, retry: false });
  const refresh = (message?: string) => {
    if (!session.current.active) return;
    setNotice(message);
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
      setRows(data.filter(row => row.siteId === siteId).sort((a, b) =>
        Number(needsSyncAttention(b)) - Number(needsSyncAttention(a)) || Date.parse(b.createdAt) - Date.parse(a.createdAt)));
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
    <DialogContent size="lg">
      <DialogHeader className="gap-1 px-4 py-3 pr-12 sm:pl-6">
        <DialogTitle>{label("pos.sync.queue", "Queued Operations")}</DialogTitle>
        <DialogDescription className="sr-only">Review queued sales and check payment status.</DialogDescription>
        <ToggleGroup type="single" role="radiogroup" size="sm" className="h-auto max-w-full flex-wrap justify-start self-start" aria-label="Filter queued operations"
          value={filter} onValueChange={value => { if (value === "all" || value === "attention" || value === "recovering") { setFilter(value); setNotice(undefined); } }}>
          <ToggleGroupItem value="all">{label("all", "All")} ({rows.length})</ToggleGroupItem>
          <ToggleGroupItem value="recovering">Recovering ({recovering.length})</ToggleGroupItem>
          <ToggleGroupItem value="attention">Needs attention ({attention.length})</ToggleGroupItem>
        </ToggleGroup>
      </DialogHeader>
      <DialogBody key={filter} className="space-y-3 bg-muted/20 px-3 py-3 sm:px-5">
        {listError && <div role="alert" className="space-y-2 text-sm">
          <p>Unable to load queued operations. Try refreshing the list.</p>
          <Button variant="outline" size="sm" disabled={loading} onClick={() => { setLoading(true); refresh(); }}>Refresh list</Button>
        </div>}
        {retryError && <p role="alert" className="text-sm text-destructive">{retryError}</p>}
        {loading ? <p role="status">Loading queued operations…</p> : visible.length === 0 && !listError
          ? <p className="py-8 text-center text-sm text-muted-foreground">{filter === "attention" ? "No operations need attention" :
            filter === "recovering" ? "No operations recovering" : label("pos.sync.emptyQueue", "No queued operations")}</p>
          : visible.map(row => <SyncCaseRow key={row.id} row={row} refresh={refresh}
            onReview={onReviewOrder && ((id, rowId) => {
              if (!session.current.active || !siteId) return;
              onOpenChange(false); onReviewOrder(id, rowId);
            })} />)}
      </DialogBody>
      <DialogFooter className="flex-row flex-wrap items-center justify-end px-3 py-3 sm:px-5">
        {notice && <p role="status" className="min-w-0 flex-auto basis-full text-sm sm:flex-1">{notice}</p>}
        <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>Close queue</Button>
        <Button size="sm" disabled={!siteId || retrying || loading} onClick={() => void retry()}>
          {retrying ? "Retrying sync…" : label("pos.sync.retry", "Retry sync")}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}