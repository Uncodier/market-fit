import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { toast } from "sonner";
import { useRecoveredOrderPayment } from "@/app/pos/hooks/use-recovered-order-payment";
import { canStartPosRemoteRequest, requirePosRemotePermission } from "@/app/pos/local/remote-permission";
import { resolvePendingOrder } from "@/app/pos/local/resolve-pending-order";
import type { ReplacementPayment } from "@/app/pos/replacement-payment";
import { posOrderVersion } from "@/app/pos/order-version";

jest.mock("@/app/pos/local/resolve-pending-order", () => ({ resolvePendingOrder: jest.fn() }));
jest.mock("@/app/pos/local/remote-permission", () => ({ requirePosRemotePermission: jest.fn(), canStartPosRemoteRequest: jest.fn() }));
jest.mock("sonner", () => ({ toast: { error: jest.fn() } }));

const payment = { order: { id: "order", site_id: "site", sales: { amount_due: 8 } },
  row: { siteId: "site", payload: { kind: "checkout", data: { userId: "cashier" } } } } as ReplacementPayment;
const lease = { siteId: "site", userId: "cashier", generation: 1, expiresAt: Infinity, role: "collaborator" };
let open: boolean;
const isOpen = () => open;
const options = { siteId: "site", userId: "cashier", ready: true, amountDue: 8 };
function setup() {
  const select = jest.fn();
  const initiate = jest.fn();
  const hook = renderHook((props: typeof options) => {
    const [activeOrderId, setId] = useState("previous-customer");
    const [orderVersion, setVersion] = useState("");
    return useRecoveredOrderPayment({ ...props, activeOrderId, orderVersion,
      selectReviewedOrder: order => { select(order); setId(order.id); setVersion(posOrderVersion(order)); return true; },
      initiateCheckout: () => initiate(activeOrderId, orderVersion),
    });
  }, { initialProps: options });
  return { ...hook, select, initiate };
}

beforeEach(() => {
  jest.resetAllMocks();
  open = true;
  jest.mocked(requirePosRemotePermission).mockReturnValue(lease);
  jest.mocked(canStartPosRemoteRequest).mockReturnValue(true);
  jest.mocked(resolvePendingOrder).mockResolvedValue("order");
});

it("opens the normal form for the newly rendered order, not the previous customer's cart", async () => {
  const view = setup();
  await act(async () => { expect(await view.result.current(payment, isOpen)).toBe(true); });
  expect(resolvePendingOrder).toHaveBeenCalledWith("site", "order", expect.any(Function), payment.row);
  expect(view.select).toHaveBeenCalledWith(payment.order);
  expect(view.initiate).toHaveBeenCalledTimes(1);
  expect(view.initiate).toHaveBeenCalledWith("order", posOrderVersion(payment.order));
});

it.each(["close", "switch site", "switch cashier", "lease expires", "catalog unavailable"])(
  "does not replace the cart after %s during the queue read", async change => {
    let resolve!: (id: string) => void;
    jest.mocked(resolvePendingOrder).mockReturnValue(new Promise(done => { resolve = done; }));
    const view = setup();
    let load!: Promise<boolean>;
    await act(async () => { load = view.result.current(payment, isOpen); });
    switch (change) {
      case "close": open = false; break;
      case "switch site": view.rerender({ ...options, siteId: "other" }); break;
      case "switch cashier": view.rerender({ ...options, userId: "other" }); break;
      case "lease expires": jest.mocked(canStartPosRemoteRequest).mockReturnValue(false); break;
      default: view.rerender({ ...options, ready: false });
    }
    await act(async () => { resolve("order"); expect(await load).toBe(false); });
    expect(view.select).not.toHaveBeenCalled();
    expect(view.initiate).not.toHaveBeenCalled();
  });

it("keeps the cart on queue read failure and never opens payment", async () => {
  jest.mocked(resolvePendingOrder).mockRejectedValue(new Error("Unsettled operation"));
  const view = setup();
  await expect(view.result.current(payment, isOpen)).rejects.toThrow("Unsettled operation");
  expect(view.select).not.toHaveBeenCalled();
  expect(view.initiate).not.toHaveBeenCalled();
});

it("requires a fresh cashier lease, not another actor's or a read-only role", async () => {
  const view = setup();
  for (const invalid of [{ ...lease, userId: "other" }, { ...lease, role: "marketing" }]) {
    jest.mocked(requirePosRemotePermission).mockReturnValue(invalid);
    await expect(view.result.current(payment, isOpen)).resolves.toBe(false);
  }
  expect(resolvePendingOrder).not.toHaveBeenCalled();
  expect(view.select).not.toHaveBeenCalled();
});

it("does not offer an unexpected collection amount if cart reconstruction differs from the fresh balance", async () => {
  const view = setup();
  view.rerender({ ...options, amountDue: 10 });
  await act(async () => { await view.result.current(payment, isOpen); });
  expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("reviewed balance"));
  expect(view.initiate).not.toHaveBeenCalled();
});