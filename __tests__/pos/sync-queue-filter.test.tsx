import { act, fireEvent, render, screen } from "@testing-library/react";
import { PosSyncIssues } from "@/app/pos/components/PosSyncIssues";
import { listOutbox } from "@/app/pos/local/outbox";
import type { PosOutboxRow } from "@/app/pos/local/types";

let mockRefresh: () => void;
jest.mock("@/app/pos/local/sync-engine", () => ({
  subscribePosSync: (listener: () => void) => { mockRefresh = listener; return () => {}; },
}));
jest.mock("@/app/pos/local/outbox", () => ({ listOutbox: jest.fn() }));
jest.mock("@/app/pos/components/report-sync-issue", () => ({ reportSyncIssue: jest.fn() }));
jest.mock("@/app/pos/local/checkout-recovery", () => ({ reconcilePosCheckout: jest.fn() }));

function operation(id: string, status: PosOutboxRow["status"], extra: Partial<PosOutboxRow> = {}): PosOutboxRow {
  return { id, siteId: "site", clientMutationId: id, kind: "check_in", status, attempts: 1,
    payload: { kind: "check_in", data: { siteId: "site", clientMutationId: id, code: "ticket" } },
    createdAt: "2026-12-10T13:00:00Z", updatedAt: "2026-12-10T13:01:00Z", ...extra };
}

it("filters only active failures and keeps acknowledged operations in All", async () => {
  const rows = [operation("waiting", "pending"), operation("ok", "synced"), operation("in-flight", "syncing"),
    operation("incident", "failed"), operation("reported", "failed", { supportReport: { error: null, recoveryState: null } })];
  jest.mocked(listOutbox).mockResolvedValue(rows);
  render(<PosSyncIssues siteId="site" open onOpenChange={() => {}} t={key => key} />);
  expect(await screen.findByRole("radio", { name: "All (5)" })).toBeChecked();
  expect(screen.getByText("Reported to support")).toBeVisible();
  const failedTab = screen.getByRole("radio", { name: "Failed (1)" });
  fireEvent.click(failedTab);
  expect(failedTab).toBeChecked();
  expect(screen.getByText("#incident")).toBeVisible();
  expect(screen.queryByText("Reported to support")).not.toBeInTheDocument();
  for (const id of ["ok", "waiting", "in-flight"]) expect(screen.queryByText(id)).not.toBeInTheDocument();
  jest.mocked(listOutbox).mockResolvedValue(rows.slice(0, 3));
  await act(async () => { mockRefresh(); });
  expect(screen.getByRole("radio", { name: "Failed (0)" })).toBeChecked();
  expect(screen.getByText("No failed operations")).toBeVisible();
  fireEvent.click(screen.getByRole("radio", { name: "All (3)" }));
  expect(screen.getByText("#ok")).toBeVisible();
});