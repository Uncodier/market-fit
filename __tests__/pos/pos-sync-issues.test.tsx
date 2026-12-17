import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { PosSyncIssues } from "@/app/pos/components/PosSyncIssues";
import { reportPosSyncError } from "@/app/pos/actions/report-sync-error";
import { fetchPosCheckoutStatus } from "@/app/pos/checkout-status-client";
import { checkoutCart } from "@/app/commerce/checkout";
import { getPosDb } from "@/app/pos/local/db";
import { enqueueCheckout, enqueueOutbox, listOutbox, updateOutboxRow } from "@/app/pos/local/outbox";
import { drainPosOutbox, refreshPosSyncCounts, subscribePosSync } from "@/app/pos/local/sync-engine";
import type { PosOutboxRow } from "@/app/pos/local/types";
import type { PosCheckoutRecovery } from "@/app/pos/checkout-recovery-types";

jest.mock("@/app/pos/checkout-status-client", () => ({ fetchPosCheckoutStatus: jest.fn() }));
jest.mock("@/app/pos/actions/report-sync-error", () => ({ reportPosSyncError: jest.fn() }));
jest.mock("@/app/commerce/checkout", () => ({ checkoutCart: jest.fn() }));
jest.mock("@/app/pos/local/db", () => ({ getPosDb: jest.fn() }));
jest.mock("@/app/pos/local/location-permission-state", () => ({
  requirePosPermission: jest.fn((siteId: string) => ({ siteId, userId: "cashier", generation: 1 })),
  getPosPermissionLease: jest.fn((siteId: string) => ({ siteId, userId: "cashier", generation: 1 })),
  isPosPermissionCurrent: jest.fn(() => true),
}));
jest.mock("@/app/pos/local/outbox", () => ({
  listOutbox: jest.fn(), updateOutboxRow: jest.fn(), mapLocalId: jest.fn(),
  enqueueOutbox: jest.fn(), enqueueCheckout: jest.fn(),
}));
jest.mock("@/app/pos/local/sync-engine", () => ({
  drainPosOutbox: jest.fn(), subscribePosSync: jest.fn(), refreshPosSyncCounts: jest.fn(),
}));

const payments = [
  { paymentId: "receipt-cash", method: "cash", amount: 12.25, tendered: 15, change: 2.75 },
  { paymentId: "receipt-card", method: "card", amount: 7.5 },
];
function checkoutRow(patch: Partial<PosOutboxRow> = {}): PosOutboxRow {
  return {
    id: "attempt-a", siteId: "site-a", kind: "checkout", clientMutationId: "mutation-a",
    payload: { kind: "checkout", data: {
      siteId: "site-a", userId: "cashier", clientMutationId: "mutation-a",
      fulfillment: "pickup", source: "pos", intent: "pay", lines: [], payments,
      existingOrderId: "existing-order", registerSessionId: "register-a",
    } },
    status: "failed", attempts: 3, lastError: "Checkout response was lost",
    createdAt: "2026-09-30T10:00:00Z", updatedAt: "2026-09-30T10:01:00Z",
    ...patch,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

let storedRows: PosOutboxRow[];
let subscriptions: { siteId?: string; listener: () => void; unsubscribe: jest.Mock }[];
const onOpenChange = jest.fn();
const props = { siteId: "site-a", open: true, onOpenChange, t: (key: string) => key };

beforeEach(() => {
  jest.clearAllMocks();
  storedRows = [checkoutRow()];
  subscriptions = [];
  jest.mocked(listOutbox).mockReset().mockImplementation(async (siteId) => storedRows.filter((row) => row.siteId === siteId));
  jest.mocked(getPosDb).mockReturnValue({
    outbox: { get: jest.fn(async (id: string) => storedRows.find((row) => row.id === id)),
      update: jest.fn(async (id: string, patch: Partial<PosOutboxRow>) => {
        storedRows = storedRows.map((row) => row.id === id ? { ...row, ...patch } : row);
        return 1;
      }) },
    transaction: jest.fn(async (_mode: string, _table: unknown, action: () => Promise<void>) => action()),
  } as unknown as ReturnType<typeof getPosDb>);
  jest.mocked(updateOutboxRow).mockImplementation(async (id, patch) => {
    storedRows = storedRows.map((row) => row.id === id ? { ...row, ...patch } : row);
  });
  jest.mocked(subscribePosSync).mockImplementation((listener, siteId) => {
    const unsubscribe = jest.fn();
    subscriptions.push({ siteId, unsubscribe, listener: () => listener({
      online: true, pulling: false, syncing: false, pendingCount: 0, failedCount: 1,
      lastPulledAt: null, lastOrdersPulledAt: null, lastError: null,
    }) });
    return unsubscribe;
  });
  jest.mocked(drainPosOutbox).mockReset().mockResolvedValue(undefined);
  jest.mocked(refreshPosSyncCounts).mockResolvedValue(undefined);
  jest.mocked(fetchPosCheckoutStatus).mockReset().mockResolvedValue({ data: {
    state: "payment_recorded", message: "Receipt exists; fulfillment still needs review.",
    orderId: "recovered-order", saleId: "recovered-sale",
  } });
});

it("only clears the alert after support accepts the report and keeps the original payment on reload", async () => {
  const original = storedRows[0];
  const sending = deferred<{ ok: true }>();
  jest.mocked(reportPosSyncError).mockReturnValueOnce(sending.promise);
  const view = render(<PosSyncIssues {...props} />);
  fireEvent.click(await screen.findByRole("button", { name: "Clear & send to technical support" }));
  await waitFor(() => expect(reportPosSyncError).toHaveBeenCalledWith({
    orderContext: expect.objectContaining({ checkout: expect.objectContaining({ intent: "pay", paymentCount: 2, queuedPaymentTotal: 19.75 }) }),
    siteId: original.siteId, source: "manual", operation: "checkout", error: original.lastError, clientMutationId: original.clientMutationId, attempts: original.attempts,
  }));
  expect(storedRows).toEqual([original]);
  sending.resolve({ ok: true });
  expect(await screen.findByText("Reported to support")).toBeInTheDocument();
  expect(storedRows).toEqual([{ ...original, supportReport: { error: original.lastError, recoveryState: null } }]);
  expect(refreshPosSyncCounts).toHaveBeenCalledWith(original.siteId);
  expect(checkoutCart).not.toHaveBeenCalled();
  view.unmount(); render(<PosSyncIssues {...props} />);
  expect(await screen.findByText("Reported to support")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Check payment status" })).toBeEnabled();
});
it.each(["send failure", "changed diagnostic"])("does not clear the alert after %s", async (scenario) => {
  const sending = deferred<{ ok: true } | { error: string }>();
  jest.mocked(reportPosSyncError).mockReturnValueOnce(sending.promise);
  render(<PosSyncIssues {...props} />);
  fireEvent.click(await screen.findByRole("button", { name: "Clear & send to technical support" }));
  await waitFor(() => expect(reportPosSyncError).toHaveBeenCalledTimes(1));
  if (scenario === "changed diagnostic") storedRows = [{ ...storedRows[0], lastError: "A new sync error" }];
  sending.resolve(scenario === "send failure" ? { error: "Unable to send POS sync error email" } : { ok: true });
  expect(await screen.findByText(scenario === "send failure" ? /Unable to confirm the support report/ : /The operation changed/)).toBeInTheDocument();
  expect(storedRows[0]).not.toHaveProperty("supportReport");
  expect(screen.getByRole("button", { name: "Clear & send to technical support" })).toBeEnabled();
});

function expectNoBlindRetry() {
  expect(enqueueCheckout).not.toHaveBeenCalled();
  expect(enqueueOutbox).not.toHaveBeenCalled();
  expect(checkoutCart).not.toHaveBeenCalled();
  expect(drainPosOutbox).not.toHaveBeenCalled();
}

it("takes the cashier from a failed cash receipt to its review without retrying or offering cancellation", async () => {
  const row = checkoutRow({ recoveryState: "review_required" });
  if (row.payload.kind !== "checkout") throw new Error("Expected checkout fixture");
  Object.assign(row.payload.data, { originLocationId: "store", promotionId: "discount", expectedOrderVersion: "snapshot",
    payments: [{ paymentId: "original-receipt", method: "cash", amount: 273 }] });
  storedRows = [row];
  const onReviewOrder = jest.fn();
  render(<PosSyncIssues {...props} onReviewOrder={onReviewOrder} />);
  const action = await screen.findByRole("button", { name: "Review received cash" });
  expect(screen.queryByRole("button", { name: "Cancel operation" })).not.toBeInTheDocument();
  fireEvent.click(action);
  expect(onReviewOrder).toHaveBeenCalledWith("existing-order", "attempt-a");
  expect(fetchPosCheckoutStatus).not.toHaveBeenCalled();
  expectNoBlindRetry();
});

it("does not downgrade exact recorded receipts after an in-flight status response", async () => {
  storedRows = [checkoutRow({ recoveryState: "payment_recorded", recoveryMessage: "Exact receipts recorded" })];
  jest.mocked(fetchPosCheckoutStatus).mockResolvedValueOnce({ data: { state: "processing", message: "Still processing" } });
  render(<PosSyncIssues {...props} />);
  fireEvent.click(await screen.findByRole("button", { name: "Check payment status" }));
  await waitFor(() => expect(updateOutboxRow).toHaveBeenCalledWith("attempt-a", expect.objectContaining({
    recoveryState: "payment_recorded", recoveryMessage: "Exact receipts recorded",
  })));
  expectNoBlindRetry();
});

it("does not restore an unresolved fence when a status read predates cancellation", async () => {
  const lookup = deferred<Awaited<ReturnType<typeof fetchPosCheckoutStatus>>>();
  jest.mocked(fetchPosCheckoutStatus).mockReturnValueOnce(lookup.promise);
  render(<PosSyncIssues {...props} />);
  fireEvent.click(await screen.findByRole("button", { name: "Check payment status" }));
  await waitFor(() => expect(fetchPosCheckoutStatus).toHaveBeenCalledTimes(1));
  storedRows = [checkoutRow({ recoveryState: "rejected", recoveryMessage: "Operation cancelled" })];
  await act(async () => { lookup.resolve({ data: { state: "processing", message: "Old response" } }); });
  expect(storedRows[0].recoveryState).toBe("rejected");
  expect(storedRows[0].recoveryMessage).toBe("Operation cancelled");
  expect(updateOutboxRow).not.toHaveBeenCalled();
});

it("shows order/mutation diagnostics and the queued payment sum and methods", async () => {
  storedRows = [checkoutRow({ resultOrderId: "result-order", recoveryOrderId: "recovery-order", recoverySaleId: "recovery-sale" })];
  render(<PosSyncIssues {...props} />);
  await screen.findByRole("button", { name: "Check payment status" });
  for (const [label, value] of [
    ["Client mutation ID", "mutation-a"], ["Existing order ID", "existing-order"],
    ["Result order ID", "result-order"], ["Recovery order ID", "recovery-order"],
    ["Recovery sale ID", "recovery-sale"], ["Queued payment total", "19.75"],
    ["Payment method", "cash, card"],
  ]) {
    expect(screen.getByText(`${label}:`).parentElement).toHaveTextContent(value);
  }
  expect(screen.getByText("Checkout response was lost")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /delete|mark.*success/i })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Review order" })).not.toBeInTheDocument();
  expect(fetchPosCheckoutStatus).not.toHaveBeenCalled();
  expectNoBlindRetry();
});

it("uses reconciliation to look up server status, blocks duplicate clicks, and refreshes persisted recovery", async () => {
  const lookup = deferred<Awaited<ReturnType<typeof fetchPosCheckoutStatus>>>();
  jest.mocked(fetchPosCheckoutStatus).mockReturnValueOnce(lookup.promise);
  render(<PosSyncIssues {...props} />);
  const check = await screen.findByRole("button", { name: "Check payment status" });
  fireEvent.click(check);
  fireEvent.click(check);
  expect(screen.getByRole("button", { name: "Checking payment status…" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Retry sync" })).toBeEnabled();
  await waitFor(() => expect(fetchPosCheckoutStatus).toHaveBeenCalledTimes(1));
  expect(fetchPosCheckoutStatus).toHaveBeenCalledWith({
    siteId: "site-a", clientMutationId: "mutation-a", existingOrderId: "existing-order",
    registerSessionId: "register-a", payments,
  });
  expect(updateOutboxRow).not.toHaveBeenCalled();
  expectNoBlindRetry();
  await act(async () => { lookup.resolve({ data: {
    state: "payment_recorded", message: "Receipt exists; fulfillment still needs review.",
    orderId: "recovered-order", saleId: "recovered-sale",
  } }); });
  expect(await screen.findByText("Payment recorded — checkout not confirmed complete")).toBeInTheDocument();
  expect(screen.getByText(/Payment recorded does not mean the full checkout completed/)).toBeInTheDocument();
  expect(screen.getByText("Receipt exists; fulfillment still needs review.")).toBeInTheDocument();
  expect(screen.getByText("failed")).toBeInTheDocument();
  expect(screen.queryByText("synced")).not.toBeInTheDocument();
  expect(screen.getByText("Recovery order ID:").parentElement).toHaveTextContent("recovered-order");
  expect(screen.getByRole("button", { name: "Check payment status" })).toBeEnabled();
  expect(listOutbox).toHaveBeenCalledTimes(2);
  expectNoBlindRetry();
});

it.each([
  ["rejected", "Rejected — no payment recorded", /No payment was recorded for this attempt.*Reload and review the order before a new confirmation/],
  ["payment_recorded", "Payment recorded — checkout not confirmed complete", /Do not charge again/],
  ["review_required", "Review required — payment status needs review", /do not assume the payment failed/],
] as const)("keeps %s checkouts visibly failed with explicit recovery guidance", async (recoveryState, label, explanation) => {
  storedRows = [checkoutRow({ recoveryState, recoveryMessage: "Server recovery diagnostic" })];
  render(<PosSyncIssues {...props} />);
  expect(await screen.findByText(label)).toBeInTheDocument();
  expect(screen.getByText(explanation)).toBeInTheDocument();
  expect(screen.getByText("Server recovery diagnostic")).toBeInTheDocument();
  expect(screen.getByText(recoveryState === "rejected" ? "Closed — no payment recorded" : "failed")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Check payment status" })).toBeEnabled();
  expectNoBlindRetry();
});

it("shows checkout synchronized only when reconciliation returns explicit full completion", async () => {
  jest.mocked(fetchPosCheckoutStatus).mockResolvedValueOnce({ data: {
    state: "completed", message: "Checkout completion confirmed by the server.",
    result: { success: true, orderId: "completed-order", saleId: "completed-sale" },
  } });
  render(<PosSyncIssues {...props} />);
  fireEvent.click(await screen.findByRole("button", { name: "Check payment status" }));
  expect(await screen.findByText("synced")).toBeInTheDocument();
  expect(screen.getByText("Checkout completion confirmed by the server.")).toBeInTheDocument();
  expect(screen.getByText("Result order ID:").parentElement).toHaveTextContent("completed-order");
  expect(screen.queryByRole("button", { name: "Check payment status" })).not.toBeInTheDocument();
  expectNoBlindRetry();
});

it("shows status-check failure without hiding the attempt or retrying checkout", async () => {
  jest.mocked(fetchPosCheckoutStatus).mockResolvedValueOnce({ error: "Status service is unavailable" });
  render(<PosSyncIssues {...props} />);
  fireEvent.click(await screen.findByRole("button", { name: "Check payment status" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Unable to check payment status. Try again. Status service is unavailable");
  expect(screen.getByText("mutation-a")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Check payment status" })).toBeEnabled();
  expect(updateOutboxRow).not.toHaveBeenCalled();
  expectNoBlindRetry();
  fireEvent.click(screen.getByRole("button", { name: "Check payment status" }));
  await screen.findByText("Payment recorded — checkout not confirmed complete");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expectNoBlindRetry();
});

it("reports a list-read failure and lets the operator refresh without a checkout retry", async () => {
  jest.mocked(listOutbox).mockRejectedValueOnce(new Error("IndexedDB unavailable"));
  render(<PosSyncIssues {...props} />);
  expect(screen.getByRole("status")).toHaveTextContent("Loading queued operations");
  expect(await screen.findByRole("alert")).toHaveTextContent("Unable to load queued operations");
  expect(screen.queryByText("No queued operations")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Refresh list" }));
  await screen.findByRole("button", { name: "Check payment status" });
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expectNoBlindRetry();
});

it("does not offer payment checks for pending/synced checkouts or other failed operations", async () => {
  storedRows = [checkoutRow({ id: "pending", status: "pending" }), checkoutRow({ id: "synced", status: "synced" }), {
    ...checkoutRow({ id: "lead", kind: "create_lead" }),
    payload: { kind: "create_lead", data: { siteId: "site-a", localLeadId: "local-lead", name: "Offline buyer", clientMutationId: "lead-mutation" } },
  }];
  render(<PosSyncIssues {...props} />);
  await screen.findByText("Offline buyer");
  expect(screen.getByText("Confirmed by the server")).toBeInTheDocument();
  expect(screen.getByText("Processing — saved on this device, not yet confirmed by the server")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Check payment status" })).not.toBeInTheDocument();
  expectNoBlindRetry();
});

it("keeps a durable inventory review warning on a confirmed payment", async () => {
  storedRows = [checkoutRow({ status: "synced", inventoryReviewRequired: true })];
  render(<PosSyncIssues {...props} />);
  expect(await screen.findByText(/Inventory history requires reconciliation/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Check payment status" })).not.toBeInTheDocument();
});

it("shows zero queued payment and a legacy method without inventing a charge", async () => {
  const row = checkoutRow();
  if (row.payload.kind === "checkout") { row.payload.data.payments = []; row.payload.data.paymentMethod = "cash"; }
  storedRows = [row];
  render(<PosSyncIssues {...props} />);
  await screen.findByRole("button", { name: "Check payment status" });
  expect(screen.getByText("Queued payment total:").parentElement).toHaveTextContent("0.00");
  expect(screen.getByText("Payment method:").parentElement).toHaveTextContent("cash");
  expectNoBlindRetry();
});

it.each(["recovery", "result", "existing"])("closes before invoking optional order review using the %s order", async (source) => {
  storedRows = [checkoutRow({
    recoveryOrderId: source === "recovery" ? "review-target" : null,
    resultOrderId: source !== "existing" ? "result-target" : null,
  })];
  const events: string[] = [];
  const onReviewOrder = jest.fn((id: string | undefined) => events.push(id || ""));
  render(<PosSyncIssues {...props} onOpenChange={(open) => events.push(`open:${open}`)} onReviewOrder={onReviewOrder} />);
  fireEvent.click(await screen.findByRole("button", { name: "Review order" }));
  expect(events).toEqual(["open:false", source === "recovery" ? "review-target" : source === "result" ? "result-target" : "existing-order"]);
  expect(onReviewOrder).toHaveBeenCalledWith(expect.any(String), "attempt-a");
  expectNoBlindRetry();
});

it("keeps review available with the original row when a new order has no server ID", async () => {
  const row = checkoutRow();
  if (row.payload.kind === "checkout") delete row.payload.data.existingOrderId;
  storedRows = [row];
  const onReviewOrder = jest.fn();
  render(<PosSyncIssues {...props} onReviewOrder={onReviewOrder} />);
  fireEvent.click(await screen.findByRole("button", { name: "Review order" }));
  expect(onReviewOrder).toHaveBeenCalledWith(undefined, "attempt-a");
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(storedRows).toEqual([row]);
  expectNoBlindRetry();
});

it("retains an explicit global retry with busy/error handling, separate from payment checking", async () => {
  const retry = deferred<void>();
  jest.mocked(drainPosOutbox).mockReturnValueOnce(retry.promise);
  render(<PosSyncIssues {...props} />);
  await screen.findByRole("button", { name: "Check payment status" });
  fireEvent.click(screen.getByRole("button", { name: "Retry sync" }));
  expect(screen.getByRole("button", { name: "Retrying sync…" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Check payment status" })).toBeEnabled();
  await act(async () => { retry.reject(new Error("Sync unavailable")); });
  expect(screen.getByRole("alert")).toHaveTextContent("Unable to retry sync. Try again. Sync unavailable");
  expect(screen.getByRole("button", { name: "Retry sync" })).toBeEnabled();
  expect(drainPosOutbox).toHaveBeenCalledWith("site-a");
  expect(fetchPosCheckoutStatus).not.toHaveBeenCalled();
  expect(checkoutCart).not.toHaveBeenCalled();
});

it("ignores stale site list responses and unsubscribes the previous site's updates", async () => {
  const firstRead = deferred<PosOutboxRow[]>();
  jest.mocked(listOutbox).mockReturnValueOnce(firstRead.promise);
  storedRows.push(checkoutRow({ id: "attempt-b", siteId: "site-b", clientMutationId: "mutation-b" }));
  const view = render(<PosSyncIssues {...props} />);
  view.rerender(<PosSyncIssues {...props} siteId="site-b" />);
  await screen.findByText("mutation-b");
  expect(subscriptions[0].unsubscribe).toHaveBeenCalledTimes(1);
  expect(subscriptions[1].siteId).toBe("site-b");
  await act(async () => { firstRead.resolve([checkoutRow()]); subscriptions[0].listener(); });
  expect(screen.queryByText("mutation-a")).not.toBeInTheDocument();
  expect(listOutbox).toHaveBeenCalledTimes(2);
});

it("ignores a superseded same-site list read after a sync notification", async () => {
  const firstRead = deferred<PosOutboxRow[]>();
  jest.mocked(listOutbox).mockReturnValueOnce(firstRead.promise);
  const view = render(<PosSyncIssues {...props} />);
  storedRows = [checkoutRow({ clientMutationId: "latest-mutation" })];
  act(() => subscriptions[0].listener());
  await screen.findByText("latest-mutation");
  await act(async () => { firstRead.resolve([checkoutRow()]); });
  expect(within(screen.getByRole("dialog")).queryByText("mutation-a")).not.toBeInTheDocument();
  view.unmount();
  expect(subscriptions[0].unsubscribe).toHaveBeenCalledTimes(1);
});

it.each(["site", "close"])("does not leak late reconciliation failures into a new %s session", async (change) => {
  const lookup = deferred<Awaited<ReturnType<typeof fetchPosCheckoutStatus>>>();
  jest.mocked(fetchPosCheckoutStatus).mockReturnValueOnce(lookup.promise);
  const view = render(<PosSyncIssues {...props} />);
  fireEvent.click(await screen.findByRole("button", { name: "Check payment status" }));
  await waitFor(() => expect(fetchPosCheckoutStatus).toHaveBeenCalledTimes(1));
  if (change === "site") {
    storedRows = [checkoutRow({ id: "attempt-b", siteId: "site-b", clientMutationId: "mutation-b" })];
    view.rerender(<PosSyncIssues {...props} siteId="site-b" />);
  } else {
    view.rerender(<PosSyncIssues {...props} open={false} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    view.rerender(<PosSyncIssues {...props} />);
  }
  await screen.findByRole("button", { name: "Check payment status" });
  await act(async () => { lookup.reject(new Error("Old site failure")); });
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Check payment status" })).toBeEnabled();
  expect(listOutbox).toHaveBeenCalledTimes(2);
  expectNoBlindRetry();
});

it("does not refresh a different site when an earlier reconciliation succeeds", async () => {
  const lookup = deferred<Awaited<ReturnType<typeof fetchPosCheckoutStatus>>>();
  jest.mocked(fetchPosCheckoutStatus).mockReturnValueOnce(lookup.promise);
  const view = render(<PosSyncIssues {...props} />);
  fireEvent.click(await screen.findByRole("button", { name: "Check payment status" }));
  await waitFor(() => expect(fetchPosCheckoutStatus).toHaveBeenCalledTimes(1));
  storedRows.push(checkoutRow({ id: "attempt-b", siteId: "site-b", clientMutationId: "mutation-b" }));
  view.rerender(<PosSyncIssues {...props} siteId="site-b" />);
  await screen.findByText("mutation-b");
  const recovery: PosCheckoutRecovery = { state: "payment_recorded", message: "Old site result", orderId: "old-order" };
  await act(async () => { lookup.resolve({ data: recovery }); });
  expect(screen.queryByText("Old site result")).not.toBeInTheDocument();
  expect(screen.queryByText("mutation-a")).not.toBeInTheDocument();
  expect(listOutbox).toHaveBeenCalledTimes(2);
  expectNoBlindRetry();
});

it("ignores list reads from a closed session when the same site reopens", async () => {
  const read = deferred<PosOutboxRow[]>();
  jest.mocked(listOutbox).mockReturnValueOnce(read.promise);
  const view = render(<PosSyncIssues {...props} />);
  view.rerender(<PosSyncIssues {...props} open={false} />);
  storedRows = [];
  view.rerender(<PosSyncIssues {...props} />);
  await screen.findByText("No queued operations");
  await act(async () => { read.resolve([checkoutRow()]); });
  expect(screen.queryByText("mutation-a")).not.toBeInTheDocument();
  expect(listOutbox).toHaveBeenCalledTimes(2);
});

it("does not read, subscribe or retry without an open dialog and a site", () => {
  const view = render(<PosSyncIssues {...props} open={false} />);
  view.rerender(<PosSyncIssues {...props} siteId={undefined} />);
  expect(screen.getByRole("button", { name: "Retry sync" })).toBeDisabled();
  expect(listOutbox).not.toHaveBeenCalled();
  expect(subscribePosSync).not.toHaveBeenCalled();
  expectNoBlindRetry();
});

it("allows read-only recovery for a checkout stuck syncing", async () => {
  storedRows = [checkoutRow({ status: "syncing" })];
  render(<PosSyncIssues {...props} />);
  fireEvent.click(await screen.findByRole("button", { name: "Check payment status" }));
  await waitFor(() => expect(fetchPosCheckoutStatus).toHaveBeenCalledTimes(1));
  await screen.findByText("Payment recorded — checkout not confirmed complete");
  expectNoBlindRetry();
});

it("keeps review, close and another payment check available during a stalled check", async () => {
  storedRows.push(checkoutRow({ id: "attempt-b", clientMutationId: "mutation-b" }));
  jest.mocked(fetchPosCheckoutStatus).mockReturnValueOnce(new Promise(() => {}));
  const onReviewOrder = jest.fn();
  render(<PosSyncIssues {...props} onReviewOrder={onReviewOrder} />);
  const checks = await screen.findAllByRole("button", { name: "Check payment status" });
  fireEvent.click(checks[0]);
  await waitFor(() => expect(fetchPosCheckoutStatus).toHaveBeenCalledTimes(1));
  expect(checks[1]).toBeEnabled();
  fireEvent.click(checks[1]);
  await waitFor(() => expect(fetchPosCheckoutStatus).toHaveBeenCalledTimes(2));
  const reviews = screen.getAllByRole("button", { name: "Review order" });
  expect(reviews[0]).toBeEnabled();
  fireEvent.click(reviews[0]);
  expect(onReviewOrder).toHaveBeenCalledWith("existing-order", "attempt-a");
  fireEvent.click(screen.getByRole("button", { name: "Close queue" }));
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expectNoBlindRetry();
});

it.each(["list", "check", "sync"])("releases a stalled %s wait without deleting or replaying a payment", async (operation) => {
  jest.useFakeTimers();
  const original = checkoutRow();
  storedRows = [original];
  if (operation === "list") jest.mocked(listOutbox).mockReturnValueOnce(new Promise(() => {}));
  if (operation === "check") jest.mocked(fetchPosCheckoutStatus).mockReturnValueOnce(new Promise(() => {}));
  if (operation === "sync") jest.mocked(drainPosOutbox).mockReturnValueOnce(new Promise(() => {}));
  const view = render(<PosSyncIssues {...props} />);
  try {
    await act(async () => {});
    if (operation !== "list") {
      fireEvent.click(screen.getByRole("button", { name: operation === "check" ? "Check payment status" : "Retry sync" }));
      await act(async () => {});
    }
    await act(async () => { jest.advanceTimersByTime(10_000); });
    expect(screen.getByRole("alert")).toHaveTextContent(operation === "list"
      ? "Unable to load queued operations" : "The operation is still unconfirmed");
    const nextAction = operation === "list" ? "Refresh list" : operation === "check" ? "Check payment status" : "Retry sync";
    expect(screen.getByRole("button", { name: nextAction })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Close queue" })).toBeEnabled();
    expect(storedRows).toEqual([original]);
    expect(enqueueCheckout).not.toHaveBeenCalled();
    expect(checkoutCart).not.toHaveBeenCalled();
    if (operation === "list") {
      fireEvent.click(screen.getByRole("button", { name: "Refresh list" }));
      await act(async () => {});
      expect(screen.getByText("mutation-a")).toBeInTheDocument();
    }
  } finally {
    view.unmount();
    jest.useRealTimers();
  }
});