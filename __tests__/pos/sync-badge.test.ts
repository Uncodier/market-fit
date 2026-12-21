import { posSyncBadgeView } from "@/app/pos/components/PosSyncBadge";
import type { SyncStatus } from "@/app/pos/local/sync-engine";
import { Clock } from "@/app/components/ui/icons";

const baseStatus: SyncStatus = {
  online: true,
  pulling: false,
  syncing: false,
  pendingCount: 0,
  failedCount: 0,
  lastPulledAt: "2026-10-23T12:00:00Z",
  lastOrdersPulledAt: null,
  lastError: null,
};

describe("posSyncBadgeView", () => {
  const t = (k: string) => k;

  it("shows checkmark when fully synced", () => {
    const view = posSyncBadgeView(baseStatus, t);
    expect(view.busy).toBe(false);
    expect(view.expanded).toBe(false);
  });

  it("shows spinner when pendingCount > 0 but not yet running", () => {
    const view = posSyncBadgeView({ ...baseStatus, pendingCount: 4 }, t);
    expect(view.busy).toBe(true);
    expect(view.expanded).toBe(true);
    expect(view.label).toContain("pos.sync.syncing");
    expect(view.label).toContain("4");
  });

  it("shows spinner when pulling", () => {
    const view = posSyncBadgeView({ ...baseStatus, pulling: true }, t);
    expect(view.busy).toBe(true);
    expect(view.expanded).toBe(true);
  });

  it("shows offline with count", () => {
    const view = posSyncBadgeView({ ...baseStatus, online: false, pendingCount: 2 }, t);
    expect(view.busy).toBe(false); // Queued local work is waiting, not actively syncing.
    expect(view.expanded).toBe(true);
    expect(view.label).toContain("pos.sync.offline");
    expect(view.label).toContain("2");
  });

  it("prioritizes offline over in-flight sync and retained errors", () => {
    const view = posSyncBadgeView({ ...baseStatus, online: false, syncing: true,
      pulling: true, pendingCount: 1, failedCount: 1, lastError: "Network error" }, t);
    expect(view.label).toBe("pos.sync.offline · 2");
    expect(view.busy).toBe(false);
    expect(view.Icon).toBe(Clock);
  });

  it("shows a pull error and returns to synced after recovery", () => {
    const failed = posSyncBadgeView({ ...baseStatus, lastError: "Catalog pull failed" }, t);
    expect(failed.label).toBe("pos.sync.error");
    expect(failed.expanded).toBe(true);
    const recovered = posSyncBadgeView({ ...baseStatus, lastError: null }, t);
    expect(recovered.label).toBe("pos.sync.synced");
    expect(recovered.expanded).toBe(false);
  });

  it("shows reported failures as unresolved without masking a new error", () => {
    const reported = { ...baseStatus, failedCount: 1, reportedFailedCount: 1 };
    expect(posSyncBadgeView(reported, t)).toMatchObject({ label: "Unresolved operations · 1", expanded: false, Icon: Clock });
    expect(posSyncBadgeView({ ...reported, failedCount: 2 }, t).label).toBe("Needs attention · 1");
    expect(posSyncBadgeView({ ...reported, lastError: "Catalog pull failed" }, t).label).toBe("pos.sync.error");
  });

  it("shows recovery without a red failure or double counting it offline", () => {
    const status = { ...baseStatus, pendingCount: 2, recoveringCount: 2 };
    expect(posSyncBadgeView(status, t)).toMatchObject({ label: "Recovering · 2", busy: true });
    expect(posSyncBadgeView({ ...status, online: false }, t).label).toBe("pos.sync.offline · 2");
  });
});
