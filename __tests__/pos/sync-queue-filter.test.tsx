import { act, fireEvent, render, screen } from "@testing-library/react";
import { PosSyncIssues } from "@/app/pos/components/PosSyncIssues";
import { listOutbox } from "@/app/pos/local/outbox";
import type { PosOutboxRow } from "@/app/pos/local/types";
import { checkoutRow } from "./sync-queue-fixture";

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

it("filters only active failures and keeps acknowledged operations in History", async () => {
  const rows = [operation("waiting", "pending"), operation("ok", "synced"), operation("in-flight", "syncing"),
    operation("incident", "failed"), operation("reported", "failed", { supportReport: { error: null, recoveryState: null } })];
  jest.mocked(listOutbox).mockResolvedValue(rows);
  render(<PosSyncIssues siteId="site" open onOpenChange={() => {}} t={key => key} />);
  expect(await screen.findByRole("radio", { name: "Needs attention (1)" })).toBeChecked();
  fireEvent.click(screen.getByRole("radio", { name: "History" }));
  expect(screen.getByText("Reported to support")).toBeVisible();
  const failedTab = screen.getByRole("radio", { name: "Needs attention (1)" });
  fireEvent.click(failedTab);
  expect(failedTab).toBeChecked();
  expect(screen.getByText("#incident")).toBeVisible();
  expect(screen.queryByText("Reported to support")).not.toBeInTheDocument();
  for (const id of ["ok", "waiting", "in-flight"]) expect(screen.queryByText(id)).not.toBeInTheDocument();
  jest.mocked(listOutbox).mockResolvedValue(rows.slice(0, 3));
  await act(async () => { mockRefresh(); });
  expect(screen.getByRole("radio", { name: "Needs attention (0)" })).toBeChecked();
  expect(screen.getByText("No operations need attention")).toBeVisible();
  fireEvent.click(screen.getByRole("radio", { name: "History" }));
  expect(screen.getByText("#ok")).toBeVisible();
});

it("separates automatic recovery from unresolved receipts and escalates repeated inconclusive checks", async () => {
  const retry = checkoutRow({ siteId: "site", checkoutObservation: "processing", checkoutRetryAfter: Date.now() + 5000 });
  const receipt = checkoutRow({ siteId: "site", id: "paid", recoveryState: "payment_recorded", checkoutRetryAfter: Date.now() });
  jest.mocked(listOutbox).mockResolvedValue([retry, receipt]);
  render(<PosSyncIssues siteId="site" open onOpenChange={() => {}} t={key => key} />);
  fireEvent.click(await screen.findByRole("radio", { name: "Recovering (1)" }));
  expect(screen.getByText(/Checking the original operation automatically/)).toBeVisible();
  expect(screen.queryByText("Payment recorded")).toBeNull();
  expect(screen.queryByRole("button", { name: /Report to support/ })).toBeNull();
  expect(screen.getByRole("radio", { name: "Needs attention (1)" })).toBeVisible();
  jest.mocked(listOutbox).mockResolvedValue([{ ...retry, checkoutRecoveryChecks: 5 }, receipt]);
  await act(async () => { mockRefresh(); });
  expect(screen.getByText("No operations recovering")).toBeVisible();
  fireEvent.click(screen.getByRole("radio", { name: "Needs attention (2)" }));
  expect(screen.getByText("Payment recorded")).toBeVisible();
});