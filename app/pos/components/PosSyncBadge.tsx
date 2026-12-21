"use client";

import { Button } from "@/app/components/ui/button";
import { Progress } from "@/app/components/ui/progress";
import { AlertTriangle, CheckCircle2, Clock, Loader2 } from "@/app/components/ui/icons";
import type { SyncStatus } from "@/app/pos/local/sync-engine";
import { requestPosAccessRecheck } from "@/app/pos/local/access-recheck";
import { cn } from "@/lib/utils";
import { useEffect, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/app/components/ui/popover";
import { catalogSyncLabel, PosCatalogSyncDetails } from "./PosCatalogSyncDetails";

export function posSyncBadgeProgress(status: SyncStatus) {
  if (!status.online || status.accessVerified === false || status.failedCount > 0 || status.lastError || status.catalogSync?.error) return null;
  if (status.pulling) {
    const phase = status.catalogSync?.phase;
    const step = phase === "saving" ? 3 : phase === "downloading" ? 2 : 1;
    // Count completed phases, not downloaded records. Saving must finish before full fill.
    return { label: `${step}/3`, value: ((step - 1) / 3) * 100 };
  }
  if (!status.syncing && status.pendingCount === 0 && status.lastPulledAt && status.catalogSync?.lastSuccess) {
    return { label: "3/3", value: 100 };
  }
  return null;
}

export function posSyncBadgeView(status: SyncStatus, t: (key: string) => string) {
  const networkOnline = status.networkOnline ?? status.online;
  const pending = status.pendingCount + status.failedCount;
  const busy = status.online && status.accessVerified !== false && (status.pulling || status.syncing || status.pendingCount > 0);
  const reported = status.reportedFailedCount ?? 0;
  const cleared = status.clearedFailedCount ?? reported;
  const activeErrors = status.failedCount - cleared;
  const hasError = activeErrors > 0 || !!status.lastError || !!status.catalogSync?.error;
  const expanded = !status.online || status.accessVerified === false || hasError || busy ||
    (!cleared && (!status.lastPulledAt || !!status.catalogSync?.lastSuccess));
  const text = (key: string, fallback: string) => t(key) === key ? fallback : t(key) || fallback;

  let label = t("pos.sync.synced") || "Synced";
  let tone = "text-emerald-800 bg-emerald-100 dark:text-emerald-200 dark:bg-emerald-950/50";

  if (!networkOnline) {
    label =
      pending > 0
        ? `${t("pos.sync.offline") || "Offline"} · ${pending}`
        : t("pos.sync.offline") || "Offline";
    tone = "text-amber-800 bg-amber-100 dark:text-amber-200 dark:bg-amber-950/50";
  } else if (status.accessVerified === false) {
    label = catalogSyncLabel(status, t);
    tone = "text-amber-800 bg-amber-100 dark:text-amber-200 dark:bg-amber-950/50";
  } else if (hasError) {
    label = activeErrors > 0 ? `${text("pos.queue.attention", "Needs attention")} · ${activeErrors}` : t("pos.sync.error") || "Sync error";
    tone = "text-red-800 bg-red-100 dark:text-red-200 dark:bg-red-950/50";
  } else if (status.recoveringCount) {
    label = `${text("pos.queue.recovering", "Recovering")} · ${status.recoveringCount}`;
    tone = "text-blue-800 bg-blue-100 dark:text-blue-200 dark:bg-blue-950/50";
  } else if (busy) {
    label = status.pulling ? catalogSyncLabel(status, t) : `${t("pos.sync.syncing") || "Syncing"} · ${status.pendingCount || "…"}`;
    tone = "text-blue-800 bg-blue-100 dark:text-blue-200 dark:bg-blue-950/50";
  } else if (cleared > 0) {
    // Acknowledgement is not payment evidence. Keep a compact clock, not a success check.
    label = `${text("pos.queue.unresolved", "Unresolved operations")} · ${cleared}`;
    tone = "text-amber-800 bg-amber-100 dark:text-amber-200 dark:bg-amber-950/50";
  } else if (!status.lastPulledAt) {
    label = catalogSyncLabel(status, t);
    tone = "text-amber-800 bg-amber-100 dark:text-amber-200 dark:bg-amber-950/50";
  } else if (status.catalogSync?.lastSuccess) {
    label += " · 3/3";
  }

  const Icon =
    !networkOnline || status.accessVerified === false
      ? Clock
      : hasError
        ? AlertTriangle
        : busy
          ? Loader2
          : cleared > 0 || !status.lastPulledAt ? Clock : CheckCircle2;

  return { label, tone, Icon, busy, expanded };
}

export function PosSyncBadge({
  status,
  onClick,
  onRefresh,
  locale = "en",
  t,
}: {
  status: SyncStatus;
  onClick?: () => void;
  onRefresh?: () => void;
  locale?: string;
  t: (key: string, params?: Record<string, string | number>) => string;
}) {
  const { label, tone, Icon, busy, expanded } = posSyncBadgeView(status, t);
  const progress = posSyncBadgeProgress(status);
  const [now, setNow] = useState(() => Date.now());
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open || !status.pulling || !status.online || status.accessVerified === false) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [open, status.pulling, status.online, status.accessVerified]);
  const visibleLabel = status.pulling && progress ? `${label} · ${progress.label}` : label;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={visibleLabel}
          className={cn(
            "relative isolate h-8 rounded-full text-xs font-medium overflow-hidden transition-[padding,gap,width] duration-200",
            expanded ? "gap-1.5 px-3" : "w-8 px-0 justify-center",
            tone,
          )}
          title={status.online ? status.lastError || visibleLabel : visibleLabel}
        >
          {progress && <Progress
            aria-hidden="true"
            value={progress.value}
            className="pointer-events-none absolute inset-0 h-full bg-transparent"
            indicatorClassName={cn(
              "duration-300 motion-reduce:transition-none",
              status.pulling ? "bg-blue-200/70 dark:bg-blue-800/60" : "bg-emerald-200/70 dark:bg-emerald-800/60",
            )}
          />}
          <Icon
            className={cn(
              "relative z-10 h-3.5 w-3.5 flex-shrink-0",
              busy && "animate-spin motion-reduce:animate-none",
            )}
          />
          {expanded && <span
            className={cn(
              "relative z-10 overflow-hidden whitespace-nowrap tabular-nums transition-[max-width,opacity] duration-200",
              expanded ? "max-w-64 opacity-100" : "max-w-0 opacity-0",
            )}
          >
            {visibleLabel}
          </span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)] space-y-4">
        <PosCatalogSyncDetails status={status} now={now} locale={locale} t={t} />
        <div className="flex flex-wrap gap-2">
          {onRefresh && <Button type="button" variant="outline" size="sm"
            disabled={!(status.networkOnline ?? status.online) || (status.accessVerified !== false && status.pulling)}
            onClick={status.accessVerified === false ? requestPosAccessRecheck : onRefresh}
          >{status.accessVerified === false ? "Verify POS access" : t("pos.sync.catalog.refresh")}</Button>}
          {onClick && <Button type="button" variant="ghost" size="sm" onClick={() => { setOpen(false); onClick(); }}>{t("pos.sync.queue")}{status.pendingCount + status.failedCount > 0 ? ` · ${status.pendingCount + status.failedCount}` : ""}</Button>}
        </div>
      </PopoverContent>
    </Popover>
  );
}
