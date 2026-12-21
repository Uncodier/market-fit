import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { localeMessages } from "@/app/context/locale-catalog";
import { PosOrderReviewDialog } from "@/app/pos/components/PosOrderReviewDialog";
import { PosSyncIssues } from "@/app/pos/components/PosSyncIssues";
import { fetchPosCheckoutStatus } from "@/app/pos/checkout-status-client";
import { fetchPosOrder } from "@/app/pos/operation-client";
import { sendManualSupportReport } from "@/app/pos/manual-support-report-client";
import type { PosOutboxRow } from "@/app/pos/local/types";
import type { PosOrderSnapshot } from "@/app/pos/order-snapshot";
import { checkoutRow } from "./sync-queue-fixture";

const siteId = "11111111-1111-4111-8111-111111111111";
const orderId = "22222222-2222-4222-8222-222222222222";
const saleId = "33333333-3333-4333-8333-333333333333";
const cashier = "44444444-4444-4444-8444-444444444444";
const order = { id: orderId, site_id: siteId, sale_id: saleId, status: "pending", order_number: "ORD-123",
  sales: { amount: 20, amount_due: 20, status: "pending", payments: [] }, total: 20, currency: "MXN",
  sale_order_items: [{ id: "tea", catalog_item_id: "tea", name: "Tea", quantity: 2, unit_price: 10,
    parent_sale_order_item_id: null, metadata: null }] } as unknown as PosOrderSnapshot;
let mockRows: PosOutboxRow[];
const mockPatch = async (id: string, patch: Partial<PosOutboxRow>) => {
  mockRows = mockRows.map(r => r.id === id ? { ...r, ...patch } : r); return 1;
};
jest.mock("@/app/pos/local/db", () => ({ getPosDb: () => ({
  outbox: { get: async (id: string) => mockRows.find(r => r.id === id), update: mockPatch },
  catalogItems: { bulkGet: async () => [] }, transaction: async (_mode: string, _table: unknown, run: () => void) => run(),
}) }));
jest.mock("@/app/pos/local/outbox", () => ({ listOutbox: async () => mockRows,
  updateOutboxRow: (id: string, patch: Partial<PosOutboxRow>) => mockPatch(id, patch) }));
jest.mock("@/app/pos/local/location-permission-state", () => {
  const lease = () => ({ userId: "44444444-4444-4444-8444-444444444444", generation: 12 });
  return { getPosPermissionLease: lease, requirePosPermission: lease, isPosPermissionCurrent: () => true };
});
jest.mock("@/app/pos/local/sync-engine", () => ({ subscribePosSync: () => () => {}, refreshPosSyncCounts: jest.fn() }));
jest.mock("@/app/pos/operation-client", () => ({ fetchPosOrder: jest.fn() }));
jest.mock("@/app/pos/checkout-status-client", () => ({ fetchPosCheckoutStatus: jest.fn() }));
jest.mock("@/app/pos/manual-support-report-client", () => ({ sendManualSupportReport: jest.fn() }));
jest.mock("@/app/context/DisplayCurrencyContext", () => ({ useDisplayCurrency: () => ({ formatPrice: String }) }));
const button = (name: string) => screen.getByRole("button", { name });
const dispatch = jest.mocked(fetch);
const onPayment = jest.fn(), onDraft = jest.fn();
const review = () => render(<PosOrderReviewDialog siteId={siteId} rowId="attempt-a" onRegisterPayment={onPayment}
  onRegisterDraft={onDraft} onOpenChange={jest.fn()} />);
beforeEach(() => {
  jest.clearAllMocks();
  const row = checkoutRow({ siteId });
  Object.assign(row.payload.data, { userId: cashier, existingOrderId: orderId, lines: [{ catalogItemId: siteId, quantity: 2 }],
    payments: [{ method: "cash", paymentId: saleId, amount: 20 }], originLocationId: siteId, registerSessionId: orderId,
    expectedOrderVersion: "snapshot", posOperationIdentity: { version: 1, deviceId: siteId, createdAt: row.createdAt } });
  mockRows = [row];
  onPayment.mockResolvedValue(true); onDraft.mockResolvedValue(true);
  jest.mocked(fetchPosOrder).mockResolvedValue({ data: order });
  jest.mocked(fetchPosCheckoutStatus).mockResolvedValue({ data: { state: "not_found", message: "Missing" } });
});

it.each([true, false])("closes an unadmitted attempt before opening the payment form, existing=%s", async existing => {
  if (!existing) Object.assign(mockRows[0].payload.data, { existingOrderId: undefined, expectedOrderVersion: undefined });
  const rejection = { state: "rejected", message: "Fenced", orderId: existing ? orderId : null };
  dispatch.mockResolvedValueOnce({ ok: true, json: async () => ({ data: rejection }) } as Response);
  review();
  fireEvent.click(await screen.findByRole("button", { name: "Register payment" }));
  expect(dispatch).not.toHaveBeenCalled();
  expect(fetchPosCheckoutStatus).not.toHaveBeenCalled();
  fireEvent.click(button("Confirm replacement"));
  await waitFor(() => expect(existing ? onPayment : onDraft).toHaveBeenCalledTimes(1));
  expect(existing ? onDraft : onPayment).not.toHaveBeenCalled();
  expect(dispatch).toHaveBeenCalledTimes(1);
  expect(dispatch.mock.calls[0][0]).toBe("/api/pos/checkout-cancel");
  expect(mockRows[0]).toMatchObject({ recoveryState: "rejected", clientMutationId: "mutation-a", status: "failed" });
});

it.each(["completed", "payment_recorded", "review_required", "processing"] as const)("never opens another payment after %s", async state => {
  const outcome = { state, message: "Server evidence", orderId, saleId,
    ...(state === "completed" && { result: { success: true as const, orderId, saleId } }) };
  jest.mocked(fetchPosCheckoutStatus).mockResolvedValueOnce({ data: outcome });
  review();
  fireEvent.click(await screen.findByRole("button", { name: "Register payment" }));
  fireEvent.click(button("Confirm replacement"));
  await screen.findByRole("status");
  expect(onPayment).not.toHaveBeenCalled(); expect(onDraft).not.toHaveBeenCalled();
  expect(dispatch).not.toHaveBeenCalled();
  expect(mockRows[0].status).toBe(state === "completed" ? "synced" : "failed");
});

it("clears a payment without cancelling its order, opening a payment or sending a support report", async () => {
  const data = { state: "rejected", orderId, message: "Original attempt blocked" };
  dispatch.mockResolvedValueOnce({ ok: true, json: async () => ({ data }) } as Response);
  const original = mockRows[0].payload;
  render(<PosSyncIssues siteId={siteId} open onOpenChange={jest.fn()} t={key => key} onReviewOrder={jest.fn()} />);
  fireEvent.click(await screen.findByRole("radio", { name: "Needs attention (1)" }));
  fireEvent.click(button("More actions"));
  fireEvent.click(button("Clear payment"));
  expect(dispatch).not.toHaveBeenCalled();
  expect(screen.getByText(/Keep the order for later payment/)).toBeVisible();
  fireEvent.click(button("Confirm clear payment"));
  await screen.findByRole("radio", { name: "Needs attention (0)" });
  expect(JSON.parse(String(dispatch.mock.calls[0][1]?.body))).not.toHaveProperty("cancelOrder");
  expect(mockRows[0]).toMatchObject({ payload: original, recoveryState: "rejected", recoveryOrderId: orderId });
  expect(mockRows[0].orderCancelled).toBeUndefined();
  fireEvent.click(screen.getByRole("radio", { name: "History" }));
  expect(await screen.findByText("Closed")).toBeVisible();
  expect(sendManualSupportReport).not.toHaveBeenCalled();
  expect(onPayment).not.toHaveBeenCalled();
});

it("expires Spanish confirmations without losing the reported attempt or treating it as paid", async () => {
  jest.useFakeTimers();
  try {
    jest.mocked(sendManualSupportReport).mockResolvedValueOnce({ ok: true });
    render(<PosSyncIssues siteId={siteId} open onOpenChange={jest.fn()} t={key => localeMessages.es[key] || key} />);
    await screen.findByRole("button", { name: "Verificar pago" });
    expect(screen.queryByRole("button", { name: "Cancelar pedido y pago" })).toBeNull();
    fireEvent.click(button("Más acciones"));
    await act(async () => { fireEvent.click(button("Reportar a soporte y descartar alerta")); });
    act(() => jest.advanceTimersByTime(4999));
    expect(screen.getByRole("status")).toHaveTextContent("Soporte recibió el reporte");
    act(() => jest.advanceTimersByTime(1));
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByText(/No pudimos confirmar el cobro/)).toBeVisible();
    expect(mockRows[0].supportReport).toBeDefined();
    const data = { state: "rejected", orderId, orderCancelled: true, message: "Cancelled" };
    dispatch.mockResolvedValueOnce({ ok: true, json: async () => ({ data }) } as Response);
    fireEvent.click(button("Cancelar pedido y pago"));
    fireEvent.change(screen.getByLabelText("Motivo de cancelación"), { target: { value: "Duplicate" } });
    await act(async () => { fireEvent.click(button("Confirmar cancelación")); });
    expect(screen.getByRole("status")).toHaveTextContent("Pedido e intento de pago cancelados");
    act(() => jest.advanceTimersByTime(5000));
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByText("Reportado a soporte")).toBeNull();
    expect(screen.getByText("Cerrado")).toBeVisible();
  } finally { jest.useRealTimers(); }
});

it("does not offer a fresh cart when an uncreated draft was explicitly cancelled", async () => {
  Object.assign(mockRows[0].payload.data, { existingOrderId: undefined, expectedOrderVersion: undefined });
  const data = { state: "rejected", orderId: null, orderCancelled: true, message: "Attempt closed" };
  dispatch.mockResolvedValueOnce({ ok: true, json: async () => ({ data }) } as Response);
  review();
  fireEvent.click(await screen.findByRole("button", { name: "Cancel order and payment" }));
  fireEvent.change(screen.getByLabelText("Cancellation reason"), { target: { value: "Wrong order" } });
  fireEvent.click(button("Confirm cancellation"));
  await screen.findByText("Closed");
  expect(screen.queryByRole("button", { name: "Register payment" })).toBeNull();
  expect(onDraft).not.toHaveBeenCalled();
});

it("recovers a completed attempt from Cancel without deleting the row or offering another payment", async () => {
  const data = { state: "completed", orderId, saleId, message: "Completed", result: { success: true, orderId, saleId } };
  dispatch.mockResolvedValueOnce({ ok: true, json: async () => ({ data }) } as Response);
  review();
  fireEvent.click(await screen.findByRole("button", { name: "Cancel order and payment" }));
  fireEvent.change(screen.getByLabelText("Cancellation reason"), { target: { value: "Duplicate" } });
  fireEvent.click(button("Confirm cancellation"));
  await screen.findByText("Synced");
  expect(screen.queryByRole("button", { name: "Register payment" })).not.toBeInTheDocument();
  expect(mockRows).toHaveLength(1); expect(mockRows[0]).toMatchObject({ status: "synced", resultOrderId: orderId, resultSaleId: saleId, lastError: null });
});

it("keeps a refused cancellation visible in the correct footer and removes only a confirmed attempt from Failed", async () => {
  mockRows.push(checkoutRow({ id: "attempt-b", clientMutationId: "mutation-b", siteId, resultOrderNumber: "B" }));
  const data = { state: "review_required", message: "Review required" };
  dispatch.mockResolvedValueOnce({ ok: true, json: async () => ({ data }) } as Response)
    .mockResolvedValueOnce({ ok: true, json: async () => ({ data: { state: "rejected", orderId, orderCancelled: true, message: "Cancelled" } }) } as Response);
  render(<PosSyncIssues siteId={siteId} open onOpenChange={jest.fn()} t={key => key} onReviewOrder={jest.fn()} />);
  fireEvent.click(await screen.findByRole("radio", { name: "Needs attention (2)" }));
  const [first, second] = screen.getAllByRole("group", { name: /^Actions for/ }).map(node => within(node));
  function cancelFirst() {
    const more = first.getByRole("button", { name: "More actions" });
    if (more.getAttribute("aria-expanded") === "false") fireEvent.click(more);
    fireEvent.click(first.getByRole("button", { name: "Cancel order and payment" }));
    expect(first.queryByRole("button", { name: "Review order" })).toBeNull();
    expect(second.getByRole("button", { name: "More actions" })).toBeEnabled();
    fireEvent.change(first.getByLabelText("Cancellation reason"), { target: { value: "Duplicate" } });
    fireEvent.click(first.getByRole("button", { name: "Confirm cancellation" }));
  }
  cancelFirst();
  expect(await first.findByRole("alert")).toHaveTextContent("Not cancelled");
  expect(second.queryByRole("alert")).toBeNull();
  expect(first.getByRole("button", { name: "Check payment status" })).toBeEnabled();
  cancelFirst();
  await screen.findByRole("radio", { name: "Needs attention (1)" });
  expect(screen.getByRole("group", { name: "Actions for #B" })).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent("Order and payment attempt cancelled");
  expect(JSON.parse(String(dispatch.mock.calls[1][1]?.body))).toMatchObject({ cancelOrder: true });
  expect(mockRows[0].orderCancelled).toBe(true);
  expect(mockRows).toHaveLength(2);
  expect(mockRows[0].recoveryState).toBe("rejected");
  expect(mockRows[1].recoveryState).toBeUndefined();
  expect(dispatch).toHaveBeenCalledTimes(2);
  expect(onPayment).not.toHaveBeenCalled();
});

it("keeps a cancelled server order linked to the failed send instead of offering a fresh cart", async () => {
  Object.assign(mockRows[0].payload.data, { existingOrderId: undefined, expectedOrderVersion: undefined, registerSessionId: undefined, intent: "send", payments: [] });
  jest.mocked(fetchPosOrder).mockResolvedValue({ data: { ...order, status: "cancelled" } });
  const data = { state: "rejected", orderId, saleId: null, orderCancelled: true, message: "Attempt closed" };
  dispatch.mockResolvedValueOnce({ ok: true, json: async () => ({ data }) } as Response);
  review();
  fireEvent.click(await screen.findByRole("button", { name: "Cancel order and payment" }));
  expect(screen.queryByRole("button", { name: "Clear payment" })).toBeNull();
  fireEvent.change(screen.getByLabelText("Cancellation reason"), { target: { value: "Order cancelled" } });
  fireEvent.click(button("Confirm cancellation"));
  await screen.findByText("Closed");
  expect(mockRows[0]).toMatchObject({ recoveryState: "rejected", recoveryOrderId: orderId });
  expect(screen.queryByRole("button", { name: "Register payment" })).toBeNull();
  expect(onDraft).not.toHaveBeenCalled();
  expect(onPayment).not.toHaveBeenCalled();
});

it("clears each of three alerts in a 63-operation queue independently of email, payment or sync", async () => {
  mockRows = Array.from({ length: 63 }, (_, i) => checkoutRow({ id: `id-${i}`, clientMutationId: `sale-${i}`,
    siteId, status: i < 3 ? "failed" : "synced", lastError: i < 3 ? "Timeout" : null }));
  for (const row of mockRows) Object.assign(row.payload.data, { userId: cashier });
  jest.mocked(sendManualSupportReport).mockResolvedValueOnce({ error: "Rate limited" }).mockResolvedValue({ ok: true });
  render(<PosSyncIssues siteId={siteId} open onOpenChange={jest.fn()} t={key => key} />);
  fireEvent.click(await screen.findByRole("radio", { name: "Needs attention (3)" }));
  for (let n = 3; n > 0; n--) {
    expect(screen.getAllByRole("article")).toHaveLength(n);
    fireEvent.click(screen.getAllByRole("button", { name: "More actions" })[0]);
    fireEvent.click(screen.getAllByRole("button", { name: "Report to support & dismiss alert" })[0]);
    await screen.findByRole("radio", { name: `Needs attention (${n - 1})` });
  }
  expect(mockRows).toHaveLength(63);
  expect(mockRows.filter(r => r.status === "failed")).toHaveLength(3);
  expect(mockRows.filter(r => r.supportReport)).toHaveLength(2);
  expect(mockRows[0].clearedAlert).toBeDefined();
  expect(fetchPosCheckoutStatus).not.toHaveBeenCalled();
  expect(dispatch).not.toHaveBeenCalled();
}, 15000);