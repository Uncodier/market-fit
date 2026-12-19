import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PosOrderReviewDialog } from "@/app/pos/components/PosOrderReviewDialog";
import { fetchPosOrder as getPosOrder } from "@/app/pos/operation-client";
import { updateOutboxRow, enqueueCheckout } from "@/app/pos/local/outbox";
import { reconcilePosCheckout } from "@/app/pos/local/checkout-recovery";
import { cancelPosCheckout } from "@/app/pos/local/cancel-checkout";
import { PosSupportReportError, reportOutboxToSupport } from "@/app/pos/local/report-outbox-to-support";
import { requestPosAccessRecheck } from "@/app/pos/local/access-recheck";
import { useOptionalPermissions } from "@/app/context/PermissionContext";
import { capabilitiesFromRole } from "@/lib/permissions/capabilities";
import { recoverReceivedCash } from "@/app/pos/local/recover-received-cash";
import { posOrderVersion } from "@/app/pos/order-version";
import { checkoutCart } from "@/app/commerce/checkout";
import type { PosOrderSnapshot } from "@/app/pos/order-snapshot";
import type { PosOutboxRow } from "@/app/pos/local/types";
import type { PosCheckoutRecovery } from "@/app/pos/checkout-recovery-types";

jest.mock("@/app/pos/operation-client", () => ({ fetchPosOrder: jest.fn() }));
jest.mock("@/app/pos/local/outbox", () => ({ listOutbox: jest.fn(), updateOutboxRow: jest.fn(), enqueueCheckout: jest.fn() }));
jest.mock("@/app/pos/local/checkout-recovery", () => ({ reconcilePosCheckout: jest.fn() }));
jest.mock("@/app/pos/local/cancel-checkout", () => ({ cancelPosCheckout: jest.fn() }));
jest.mock("@/app/pos/local/report-outbox-to-support", () => ({ PosSupportReportError: class extends Error {}, reportOutboxToSupport: jest.fn() }));
jest.mock("@/app/pos/local/access-recheck", () => ({ requestPosAccessRecheck: jest.fn() }));
jest.mock("@/app/pos/local/sync-engine", () => ({ refreshPosSyncCounts: jest.fn() }));
jest.mock("@/app/context/PermissionContext", () => ({ useOptionalPermissions: jest.fn(() => null) }));
const mockBulkGet = jest.fn();
const mockGetRow = jest.fn();
jest.mock("@/app/pos/local/db", () => ({ getPosDb: () => ({ catalogItems: { bulkGet: mockBulkGet }, outbox: { get: mockGetRow } }) }));
jest.mock("@/app/pos/local/recover-received-cash", () => ({
  ...jest.requireActual("@/app/pos/local/recover-received-cash"), recoverReceivedCash: jest.fn(),
}));
jest.mock("@/app/commerce/checkout", () => ({ checkoutCart: jest.fn() }));
jest.mock("@/app/context/DisplayCurrencyContext", () => ({
  useDisplayCurrency: () => ({ formatPrice: (amount: number, currency: string) => `${currency} ${amount.toFixed(2)}` }),
}));

const order = {
  id: "order-a", site_id: "site-a", sale_id: "sale-a", order_number: "POS-123",
  status: "pending", currency: "MXN", total: 100,
  sales: { amount: 100, amount_due: 100, payments: [], status: "pending" },
  sale_order_items: [{ id: "line-a", catalog_item_id: "coffee", name: "Coffee", quantity: 2,
    unit_price: 50, status: "pending", metadata: null, parent_sale_order_item_id: null }],
} as unknown as PosOrderSnapshot;
const baseRow: PosOutboxRow = {
  id: "original-row", siteId: "site-a", kind: "checkout", clientMutationId: "original-mutation",
  status: "failed", attempts: 1, recoveryState: "review_required",
  createdAt: "2026-10-22T10:00:00Z", updatedAt: "2026-10-22T10:00:00Z",
  payload: { kind: "checkout", data: {
    siteId: "site-a", userId: "cashier", clientMutationId: "original-mutation",
    existingOrderId: "order-a", source: "pos", fulfillment: "pickup", intent: "pay",
    lines: [{ catalogItemId: "coffee", quantity: 2 }],
    payments: [{ paymentId: "original-receipt", method: "cash", amount: 100 }],
  } },
};
const props = { siteId: "site-a", rowId: "original-row", orderId: "order-a",
  onOpenChange: jest.fn(), onReloadOrder: jest.fn(), onContinueSelling: jest.fn() };
let rows: PosOutboxRow[];

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
function expectNoMoneyMutation() {
  expect(checkoutCart).not.toHaveBeenCalled();
  expect(enqueueCheckout).not.toHaveBeenCalled();
  expect(updateOutboxRow).not.toHaveBeenCalled();
}
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(useOptionalPermissions).mockReturnValue(null);
  mockBulkGet.mockReset().mockResolvedValue([]);
  rows = [{ ...baseRow }];
  mockGetRow.mockReset().mockImplementation(async (id: string) => rows.find(row => row.id === id));
  jest.mocked(getPosOrder).mockReset().mockResolvedValue({ data: order });
  jest.mocked(reconcilePosCheckout).mockReset().mockResolvedValue({ state: "review_required", message: "Needs review" });
  props.onReloadOrder.mockReset().mockResolvedValue(true);
  jest.mocked(recoverReceivedCash).mockReset();
});

function eligibleCash() {
  if (baseRow.payload.kind !== "checkout") throw new Error("Missing checkout fixture");
  const promoOrder = { ...order, origin_location_id: "store", promotion_id: "promo", discount_total: 10,
    sales: { ...order.sales!, source: "shop" } };
  rows = [{ ...baseRow, payload: { kind: "checkout", data: { ...baseRow.payload.data, promotionId: "promo",
    registerSessionId: "register", originLocationId: "store", expectedOrderVersion: posOrderVersion(promoOrder),
    lines: [{ catalogItemId: "coffee", quantity: 3 }],
    payments: [{ paymentId: "original-receipt", method: "cash", amount: 140 }] } } }];
  jest.mocked(getPosOrder).mockResolvedValue({ data: promoOrder });
  return promoOrder;
}
const cashButton = () => screen.getByRole("button", { name: "Sync received cash" });
const cashConsent = () => screen.getByRole("checkbox", { name: /already received exactly MXN 140.00 in cash/ });
function expectNoReplacementOrCancel() {
  for (const name of ["Register payment", "Reload order for new confirmation", "Cancel operation"]) {
    expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
  }
}

it("compares registered and queued details, requires exact cash consent and refreshes the original attempt once", async () => {
  eligibleCash();
  const work = deferred<void>();
  jest.mocked(recoverReceivedCash).mockReturnValue(work.promise);
  const onRegisterPayment = jest.fn();
  render(<PosOrderReviewDialog {...props} onRegisterPayment={onRegisterPayment} />);
  await screen.findByRole("heading", { name: "Registered order items" });
  expect(screen.getByText("2 × MXN 50.00")).toBeInTheDocument();
  expect(screen.getByText("3 × Coffee")).toBeInTheDocument();
  expect(screen.getByText("MXN 140.00")).toBeVisible();
  expect(screen.getByText("Balance due").parentElement).toHaveTextContent("MXN 100.00");
  expect(cashButton()).toBeDisabled();
  expectNoReplacementOrCancel();
  fireEvent.click(cashButton());
  expect(recoverReceivedCash).not.toHaveBeenCalled();
  fireEvent.click(cashConsent());
  fireEvent.click(cashButton());
  await waitFor(() => expect(recoverReceivedCash).toHaveBeenCalledWith("site-a", "original-row"));
  const retrying = screen.getByRole("button", { name: "Syncing received cash…" });
  expect(retrying).toBeDisabled();
  fireEvent.click(retrying);
  expectNoReplacementOrCancel();
  rows = [{ ...rows[0], status: "synced" }];
  await act(async () => { work.resolve(); });
  expect(screen.getByText("Synced")).toBeVisible();
  expectNoReplacementOrCancel();
  expect(screen.queryByRole("button", { name: "Check payment status" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Continue selling" })).toBeEnabled();
  expect(screen.queryByRole("button", { name: "Sync received cash" })).not.toBeInTheDocument();
  expect(recoverReceivedCash).toHaveBeenCalledTimes(1);
  expect(reconcilePosCheckout).not.toHaveBeenCalled();
  expect(onRegisterPayment).not.toHaveBeenCalled();
  expect(props.onReloadOrder).not.toHaveBeenCalled();
  expectNoMoneyMutation();
});

it.each(["amount", "items", "eligibility"])("rechecks %s and discards stale consent before retrying", async (change) => {
  eligibleCash();
  render(<PosOrderReviewDialog {...props} />);
  await screen.findByText("original-mutation");
  fireEvent.click(cashConsent());
  const row = rows[0];
  if (row.payload.kind !== "checkout") throw new Error("Missing checkout fixture");
  if (change === "eligibility") rows = [{ ...row, recoveryState: "payment_recorded" }];
  else rows = [{ ...row, payload: { kind: "checkout", data: { ...row.payload.data, ...(change === "amount"
    ? { payments: [{ paymentId: "original-receipt", amount: 145, method: "cash" }] }
    : { lines: [{ catalogItemId: "tea", quantity: 3 }] }) } } }];
  fireEvent.click(cashButton());
  expect(await screen.findByRole("alert")).toHaveTextContent("Payment details changed");
  if (change !== "eligibility") expect(cashButton()).toBeDisabled();
  else expect(screen.queryByRole("button", { name: "Sync received cash" })).not.toBeInTheDocument();
  expect(recoverReceivedCash).not.toHaveBeenCalled();
});

it("names added items using only the same site's catalog and keeps unknown identifiers visible", async () => {
  eligibleCash();
  const row = rows[0];
  if (row.payload.kind !== "checkout") throw new Error("Missing checkout fixture");
  rows = [{ ...row, payload: { kind: "checkout", data: { ...row.payload.data, lines: [
    ...row.payload.data.lines, { catalogItemId: "item-new", quantity: 2, modifiers: [{ catalogItemId: "mod-x", quantity: 1 }] },
  ] } } }];
  mockBulkGet.mockResolvedValue([
    { site_id: "site-a", id: "item-new", name: "Lemon cake" },
    { site_id: "site-b", id: "mod-x", name: "Private item" },
  ]);
  render(<PosOrderReviewDialog {...props} />);
  expect(await screen.findByText("2 × Lemon cake")).toBeInTheDocument();
  expect(mockBulkGet).toHaveBeenCalledWith(["item-new", "mod-x"]);
  expect(screen.getByText("2 × mod-x")).toBeInTheDocument();
  expect(screen.queryByText(/Private item/)).not.toBeInTheDocument();
});

it("refreshes evidence on failure without assuming the payment failed or exposing private details", async () => {
  eligibleCash();
  jest.mocked(recoverReceivedCash).mockRejectedValueOnce(new Error("private transport details"));
  render(<PosOrderReviewDialog {...props} />);
  await screen.findByText("original-mutation");
  fireEvent.click(cashConsent());
  fireEvent.click(cashButton());
  expect(await screen.findByRole("alert")).toHaveTextContent("Do not collect cash again");
  await waitFor(() => expect(getPosOrder).toHaveBeenCalledTimes(3));
  expect(screen.queryByText(/private transport/)).not.toBeInTheDocument();
  expect(cashConsent()).not.toBeChecked();
  expect(cashButton()).toBeDisabled();
});

it("requires fresh consent after refreshing the order", async () => {
  eligibleCash();
  render(<PosOrderReviewDialog {...props} />);
  await screen.findByText("original-mutation");
  fireEvent.click(cashConsent());
  fireEvent.click(screen.getByRole("button", { name: "Refresh order" }));
  await waitFor(() => expect(cashConsent()).toBeEnabled());
  expect(cashButton()).toBeDisabled();
  expect(recoverReceivedCash).not.toHaveBeenCalled();
});

it("does not start recovery after the review closes during the fresh order read", async () => {
  const original = eligibleCash();
  render(<PosOrderReviewDialog {...props} />);
  await screen.findByText("original-mutation");
  const read = deferred<{ data: PosOrderSnapshot }>();
  jest.mocked(getPosOrder).mockReturnValueOnce(read.promise);
  fireEvent.click(cashConsent());
  fireEvent.click(cashButton());
  await waitFor(() => expect(getPosOrder).toHaveBeenCalledTimes(2));
  fireEvent.click(screen.getByRole("button", { name: "Continue selling" }));
  await act(async () => { read.resolve({ data: original }); });
  expect(recoverReceivedCash).not.toHaveBeenCalled();
});

it("checks the original attempt from inside review without replay and displays refreshed evidence", async () => {
  const check = deferred<PosCheckoutRecovery>();
  jest.mocked(reconcilePosCheckout).mockReturnValueOnce(check.promise);
  render(<PosOrderReviewDialog {...props} orderId="stale-other-order" />);
  await screen.findByText("original-mutation");
  expect(getPosOrder).toHaveBeenCalledWith("site-a", "order-a");
  fireEvent.click(screen.getByRole("button", { name: "Check payment status" }));
  fireEvent.click(screen.getByRole("button", { name: "Checking payment status…" }));
  await waitFor(() => expect(reconcilePosCheckout).toHaveBeenCalledTimes(1));
  expect(reconcilePosCheckout).toHaveBeenCalledWith("site-a", "original-row");
  rows = [{ ...baseRow, recoveryState: "payment_recorded", recoveryMessage: "Receipts confirmed" }];
  await act(async () => { check.resolve({ state: "payment_recorded", message: "Receipts confirmed" }); });
  expect(screen.getByText("Payment recorded")).toBeVisible();
  expect(screen.getByText("Receipts confirmed")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Reload order for new confirmation" })).not.toBeInTheDocument();
  expect(screen.getByText("Queue row ID:").parentElement).toHaveTextContent("original-row");
  expect(props.onReloadOrder).not.toHaveBeenCalled();
  expectNoMoneyMutation();
});

it("reviews new checkout details and checks status with no server order request", async () => {
  const row = { ...baseRow, payload: { ...baseRow.payload, data: { ...baseRow.payload.data, existingOrderId: undefined } } } as PosOutboxRow;
  rows = [row];
  render(<PosOrderReviewDialog {...props} orderId={undefined} />);
  await screen.findByText("original-mutation");
  expect(screen.getByText("Queued payment total:").parentElement).toHaveTextContent("100.00");
  expect(screen.getByText("2 × coffee")).toBeInTheDocument();
  expect(screen.getByText(/No server order is available yet/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Check payment status" }));
  await waitFor(() => expect(reconcilePosCheckout).toHaveBeenCalledWith("site-a", "original-row"));
  await waitFor(() => expect(screen.getByRole("button", { name: "Check payment status" })).toBeEnabled());
  expect(getPosOrder).not.toHaveBeenCalled();
  expect(props.onReloadOrder).not.toHaveBeenCalled();
  expectNoMoneyMutation();
});

it("reloads only a usable unpaid order after verifying the original durable rejection", async () => {
  rows = [{ ...baseRow, recoveryState: "rejected" }];
  jest.mocked(reconcilePosCheckout).mockResolvedValue({ state: "rejected", orderId: order.id, message: "Rejected before writes" });
  render(<PosOrderReviewDialog {...props} />);
  await screen.findByText("original-mutation");
  fireEvent.click(screen.getByRole("button", { name: "Reload order for new confirmation" }));
  await waitFor(() => expect(props.onReloadOrder).toHaveBeenCalledWith("order-a"));
  expect(reconcilePosCheckout).toHaveBeenCalledWith("site-a", "original-row");
  expect(props.onContinueSelling).toHaveBeenCalledTimes(1);
  expect(props.onOpenChange).toHaveBeenCalledWith(false);
  expect(rows[0]).toEqual({ ...baseRow, recoveryState: "rejected" });
  expectNoMoneyMutation();
});

it.each(["review_required", "payment_recorded"] as const)("cannot reload ambiguous %s evidence even with an unpaid order", async (recoveryState) => {
  rows = [{ ...baseRow, recoveryState }];
  render(<PosOrderReviewDialog {...props} />);
  await screen.findByText("original-mutation");
  expect(screen.queryByRole("button", { name: "Reload order for new confirmation" })).not.toBeInTheDocument();
  expect(props.onReloadOrder).not.toHaveBeenCalled();
  expect(reconcilePosCheckout).not.toHaveBeenCalled();
  expectNoMoneyMutation();
});

it.each(["paid", "unknown", "empty", "cancelled", "foreign"])("cannot reload rejected evidence with a %s order", async (state) => {
  rows = [{ ...baseRow, recoveryState: "rejected" }];
  jest.mocked(getPosOrder).mockResolvedValue({ data: {
    ...order,
    ...(state === "paid" ? { sales: { ...order.sales!, amount_due: 0 } } : {}),
    ...(state === "unknown" ? { sales: null } : {}),
    ...(state === "empty" ? { sale_order_items: [] } : {}),
    ...(state === "cancelled" ? { status: "cancelled" } : {}),
    ...(state === "foreign" ? { site_id: "site-b" } : {}),
  } });
  render(<PosOrderReviewDialog {...props} />);
  await screen.findByText("original-mutation");
  expect(screen.queryByRole("button", { name: "Reload order for new confirmation" })).not.toBeInTheDocument();
  expect(props.onReloadOrder).not.toHaveBeenCalled();
});

it("does not reload when a fresh evidence check no longer confirms rejection", async () => {
  rows = [{ ...baseRow, recoveryState: "rejected" }];
  render(<PosOrderReviewDialog {...props} />);
  await screen.findByText("original-mutation");
  fireEvent.click(screen.getByRole("button", { name: "Reload order for new confirmation" }));
  expect(await screen.findByRole("status")).toHaveTextContent("could not rule out a partial checkout");
  expect(props.onReloadOrder).not.toHaveBeenCalled();
  expectNoMoneyMutation();
});

it("continues selling during a hanging status check without replay, deletion or cart reload", async () => {
  const check = deferred<PosCheckoutRecovery>();
  jest.mocked(reconcilePosCheckout).mockReturnValueOnce(check.promise);
  render(<PosOrderReviewDialog {...props} />);
  await screen.findByText("original-mutation");
  expect(screen.getByRole("button", { name: "Continue selling" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Check payment status" }));
  await waitFor(() => expect(reconcilePosCheckout).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByRole("button", { name: "Continue selling" }));
  expect(props.onOpenChange).toHaveBeenCalledWith(false);
  expect(props.onContinueSelling).toHaveBeenCalledTimes(1);
  const reads = mockGetRow.mock.calls.length;
  await act(async () => { check.resolve({ state: "rejected", message: "Late rejection" }); });
  expect(mockGetRow).toHaveBeenCalledTimes(reads);
  expect(props.onReloadOrder).not.toHaveBeenCalled();
  expect(rows).toEqual([baseRow]);
  expectNoMoneyMutation();
});

it.each(["site", "close"])("ignores a late reload decision after %s change", async (change) => {
  rows = [{ ...baseRow, recoveryState: "rejected" }];
  const check = deferred<PosCheckoutRecovery>();
  jest.mocked(reconcilePosCheckout).mockReturnValueOnce(check.promise);
  const view = render(<PosOrderReviewDialog {...props} />);
  await screen.findByText("original-mutation");
  fireEvent.click(screen.getByRole("button", { name: "Reload order for new confirmation" }));
  await waitFor(() => expect(reconcilePosCheckout).toHaveBeenCalledTimes(1));
  view.rerender(<PosOrderReviewDialog {...props} siteId={change === "site" ? "site-b" : "site-a"}
    rowId={undefined} orderId={undefined} />);
  await act(async () => { check.resolve({ state: "rejected", message: "Late response" }); });
  expect(props.onReloadOrder).not.toHaveBeenCalled();
  expect(props.onContinueSelling).not.toHaveBeenCalled();
  expect(screen.queryByText("Late response")).not.toBeInTheDocument();
  expectNoMoneyMutation();
});

it("keeps a failed status check safe and allows another check", async () => {
  jest.mocked(reconcilePosCheckout).mockRejectedValueOnce(new Error("private details"));
  render(<PosOrderReviewDialog {...props} />);
  await screen.findByText("original-mutation");
  fireEvent.click(screen.getByRole("button", { name: "Check payment status" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Unable to check payment status");
  expect(screen.queryByText(/private details/)).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Check payment status" })).toBeEnabled();
  expect(screen.getByText("original-mutation")).toBeInTheDocument();
  expectNoMoneyMutation();
});

it.each(["pending", "syncing", "synced"] as const)("does not reconcile %s rows or strand an unsent payment", async (status) => {
  rows = [{ ...baseRow, status, recoveryState: undefined }];
  render(<PosOrderReviewDialog {...props} />);
  await screen.findByText("original-mutation");
  if (status === "syncing") expect(screen.getByRole("button", { name: "Check payment status" })).toBeEnabled();
  else expect(screen.queryByRole("button", { name: "Check payment status" })).not.toBeInTheDocument();
  if (status === "synced") expectNoReplacementOrCancel();
  expect(screen.queryByRole("button", { name: "Reload order for new confirmation" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Continue selling" }));
  expect(reconcilePosCheckout).not.toHaveBeenCalled();
  expectNoMoneyMutation();
});

it("does not reconcile an attempt that became pending after the review loaded", async () => {
  render(<PosOrderReviewDialog {...props} />);
  await screen.findByText("original-mutation");
  rows = [{ ...baseRow, status: "pending", recoveryState: undefined }];
  fireEvent.click(screen.getByRole("button", { name: "Check payment status" }));
  await screen.findByText("Pending");
  expect(reconcilePosCheckout).not.toHaveBeenCalled();
  expectNoMoneyMutation();
});

it("does not start a server order read after the original queue read outlives its session", async () => {
  const read = deferred<PosOutboxRow>();
  mockGetRow.mockReturnValueOnce(read.promise);
  const view = render(<PosOrderReviewDialog {...props} />);
  view.rerender(<PosOrderReviewDialog {...props} rowId={undefined} orderId={undefined} />);
  await act(async () => { read.resolve(baseRow); });
  expect(getPosOrder).not.toHaveBeenCalled();
  expect(reconcilePosCheckout).not.toHaveBeenCalled();
});

it("checks even an unresolved original, and only hands off the refreshed order once rejection is verified", async () => {
  jest.mocked(reconcilePosCheckout).mockImplementationOnce(async () => {
    rows = [{ ...baseRow, recoveryState: "rejected" }];
    return { state: "rejected", orderId: order.id, message: "No writes" };
  });
  const onRegisterPayment = jest.fn().mockResolvedValue(true);
  render(<PosOrderReviewDialog {...props} onRegisterPayment={onRegisterPayment} />);
  await screen.findByText("original-mutation");
  fireEvent.click(screen.getByRole("button", { name: "Register payment" }));
  expect(onRegisterPayment).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Confirm replacement" }));
  await waitFor(() => expect(onRegisterPayment).toHaveBeenCalledWith({ row: rows[0], order }, expect.any(Function)));
  expect(reconcilePosCheckout).toHaveBeenCalledWith("site-a", "original-row");
  expect(props.onReloadOrder).not.toHaveBeenCalled();
  expectNoMoneyMutation();
});

it.each(["payment_recorded", "review_required"] as const)("prevents replacement payment for %s", async (recoveryState) => {
  rows = [{ ...baseRow, recoveryState }];
  const onRegisterPayment = jest.fn();
  render(<PosOrderReviewDialog {...props} onRegisterPayment={onRegisterPayment} />);
  await screen.findByText("original-mutation");
  if (recoveryState === "payment_recorded") expect(screen.queryByRole("button", { name: "Register payment" })).not.toBeInTheDocument();
  else expect(screen.getByRole("button", { name: "Register payment" })).toBeEnabled();
  if (recoveryState === "payment_recorded") expect(screen.queryByRole("button", { name: "Cancel operation" })).not.toBeInTheDocument();
  else expect(screen.getByRole("button", { name: "Cancel operation" })).toBeEnabled();
  expect(screen.queryByRole("button", { name: "Sync received cash" })).not.toBeInTheDocument();
  expect(onRegisterPayment).not.toHaveBeenCalled();
});

it("keeps support available after the server refuses cancellation and never opens a replacement payment", async () => {
  jest.mocked(cancelPosCheckout).mockRejectedValueOnce(new Error("Cancellation was not confirmed: checkout writes have started."));
  const onRegisterPayment = jest.fn();
  render(<PosOrderReviewDialog {...props} onRegisterPayment={onRegisterPayment} />);
  await screen.findByText("original-mutation");
  fireEvent.click(screen.getByRole("button", { name: "Cancel operation" }));
  fireEvent.change(screen.getByLabelText("Cancellation reason"), { target: { value: "Wrong tender" } });
  fireEvent.click(screen.getByRole("button", { name: "Confirm cancellation" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("checkout writes have started");
  expect(screen.queryByRole("button", { name: "Register payment" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Keep operation" }));
  expect(screen.getByRole("button", { name: "Clear & send to technical support" })).toBeEnabled();
  expect(onRegisterPayment).not.toHaveBeenCalled();
  expectNoMoneyMutation();
});

it("lets a cashier without delete permission cancel an attempt, then open payment for a kitchen-completed unpaid order", async () => {
  const capabilities = capabilitiesFromRole("collaborator");
  jest.mocked(useOptionalPermissions).mockReturnValue({ siteId: "site-a", capabilities,
    isViewOnly: false, can: command => capabilities[command] });
  const rejection = { state: "rejected" as const, orderId: order.id, message: "Cancelled before writes" };
  jest.mocked(getPosOrder).mockResolvedValue({ data: { ...order, status: "completed", total: 205,
    sales: { ...order.sales!, amount: 205, amount_due: 205 },
    sale_order_items: order.sale_order_items.map(line => ({ ...line, status: "completed", quantity: 1, unit_price: 205 })),
  } });
  jest.mocked(cancelPosCheckout).mockImplementationOnce(async () => {
    rows = [{ ...baseRow, recoveryState: "rejected" }];
    return rejection;
  });
  jest.mocked(reconcilePosCheckout).mockResolvedValue(rejection);
  const onRegisterPayment = jest.fn().mockResolvedValue(true);
  render(<PosOrderReviewDialog {...props} onRegisterPayment={onRegisterPayment} />);
  await screen.findByText("original-mutation");
  expect(screen.getByRole("button", { name: "Register payment" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel operation" }));
  fireEvent.change(screen.getByLabelText(/Cancellation reason/), { target: { value: "Wrong tender" } });
  fireEvent.click(screen.getByRole("button", { name: "Confirm cancellation" }));
  await waitFor(() => expect(cancelPosCheckout).toHaveBeenCalledWith("site-a", "original-row", "Wrong tender"));
  await screen.findByText("Closed");
  fireEvent.click(screen.getByRole("button", { name: "Register payment" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm replacement" }));
  await waitFor(() => expect(onRegisterPayment).toHaveBeenCalledWith({ row: rows[0], order: expect.objectContaining({ id: order.id, total: 205 }) }, expect.any(Function)));
  expect(reconcilePosCheckout).toHaveBeenCalledWith("site-a", "original-row");
  expectNoMoneyMutation();
});

it("can clear and report an unresolved payment from review without cancelling or collecting again", async () => {
  rows = [{ ...baseRow, lastError: "Sync issue" }];
  const pending = deferred<"reported">();
  jest.mocked(reportOutboxToSupport).mockReturnValueOnce(pending.promise);
  render(<PosOrderReviewDialog {...props} onRegisterPayment={jest.fn()} />);
  const report = await screen.findByRole("button", { name: "Clear & send to technical support" });
  fireEvent.click(report);
  fireEvent.click(report);
  expect(reportOutboxToSupport).toHaveBeenCalledTimes(1);
  expect(reportOutboxToSupport).toHaveBeenCalledWith("site-a", "original-row");
  expect(screen.getByText("Sync issue")).toBeInTheDocument();
  rows = [{ ...rows[0], supportReport: { error: "Sync issue", recoveryState: "review_required" } }];
  await act(async () => { pending.resolve("reported"); });
  expect(await screen.findByText(/Reported to support/)).toBeInTheDocument();
  expect(screen.queryByText("Sync issue")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Register payment" })).toBeEnabled();
  expect(cancelPosCheckout).not.toHaveBeenCalled();
  expect(reconcilePosCheckout).not.toHaveBeenCalled();
  expectNoMoneyMutation();
});

it("keeps the alert and report action available when the support report is not confirmed", async () => {
  jest.mocked(reportOutboxToSupport).mockRejectedValueOnce(new PosSupportReportError("Report limit reached. Try again later."));
  rows = [{ ...baseRow, lastError: "Sync issue" }];
  render(<PosOrderReviewDialog {...props} />);
  fireEvent.click(await screen.findByRole("button", { name: "Clear & send to technical support" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/support report.*limit reached/i);
  expect(screen.getByText("Sync issue")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Clear & send to technical support" })).toBeEnabled();
  expectNoMoneyMutation();
});

it("can request POS access verification while online without retrying a payment or a support report", async () => {
  render(<PosOrderReviewDialog {...props} needsAccessCheck onRegisterPayment={jest.fn()} />);
  await screen.findByText("original-mutation");
  fireEvent.click(screen.getByRole("button", { name: "Verify POS access" }));
  expect(requestPosAccessRecheck).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "Register payment" })).toBeDisabled();
  expect(reportOutboxToSupport).not.toHaveBeenCalled();
  expect(reconcilePosCheckout).not.toHaveBeenCalled();
  expectNoMoneyMutation();
});