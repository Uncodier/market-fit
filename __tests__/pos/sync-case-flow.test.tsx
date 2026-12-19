import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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
  const lease = () => ({ userId: "cashier", generation: 12 });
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
  Object.assign(row.payload.data, { existingOrderId: orderId, lines: [{ catalogItemId: "tea", quantity: 2 }] });
  mockRows = [row];
  onPayment.mockResolvedValue(true); onDraft.mockResolvedValue(true);
  jest.mocked(fetchPosOrder).mockResolvedValue({ data: order });
  jest.mocked(fetchPosCheckoutStatus).mockResolvedValue({ data: { state: "not_found", message: "Missing" } });
});

it.each([true, false])("closes an unadmitted attempt before opening the payment form, existing=%s", async existing => {
  if (!existing) Object.assign(mockRows[0].payload.data, { existingOrderId: undefined });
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

it("recovers a completed attempt from Cancel without deleting the row or offering another payment", async () => {
  const data = { state: "completed", orderId, saleId, message: "Completed", result: { success: true, orderId, saleId } };
  dispatch.mockResolvedValueOnce({ ok: true, json: async () => ({ data }) } as Response);
  review();
  fireEvent.click(await screen.findByRole("button", { name: "Cancel operation" }));
  fireEvent.change(screen.getByLabelText("Cancellation reason"), { target: { value: "Duplicate" } });
  fireEvent.click(button("Confirm cancellation"));
  await screen.findByText("Synced");
  expect(screen.queryByRole("button", { name: "Register payment" })).not.toBeInTheDocument();
  expect(mockRows).toHaveLength(1); expect(mockRows[0]).toMatchObject({ status: "synced", resultOrderId: orderId, resultSaleId: saleId, lastError: null });
});

it("clears each of three alerts in a 63-operation queue independently of email, payment or sync", async () => {
  mockRows = Array.from({ length: 63 }, (_, i) => checkoutRow({ id: `id-${i}`, clientMutationId: `sale-${i}`,
    siteId, status: i < 3 ? "failed" : "synced", lastError: i < 3 ? "Timeout" : null }));
  jest.mocked(sendManualSupportReport).mockResolvedValueOnce({ error: "Rate limited" }).mockResolvedValue({ ok: true });
  render(<PosSyncIssues siteId={siteId} open onOpenChange={jest.fn()} t={key => key} />);
  fireEvent.click(await screen.findByRole("radio", { name: "Failed (3)" }));
  for (let n = 3; n > 0; n--) {
    expect(screen.getAllByRole("article")).toHaveLength(n);
    fireEvent.click(screen.getAllByRole("button", { name: "Clear & send to technical support" })[0]);
    await screen.findByRole("radio", { name: `Failed (${n - 1})` });
  }
  expect(mockRows).toHaveLength(63);
  expect(mockRows.filter(r => r.status === "failed")).toHaveLength(3);
  expect(mockRows.filter(r => r.supportReport)).toHaveLength(2);
  expect(mockRows[0].clearedAlert).toBeDefined();
  expect(fetchPosCheckoutStatus).not.toHaveBeenCalled();
  expect(dispatch).not.toHaveBeenCalled();
}, 15000);