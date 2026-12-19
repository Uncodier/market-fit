import { act, renderHook, waitFor } from "@testing-library/react";
import type { CatalogItem } from "@/app/types";
import { useRecoveredDraftPayment } from "@/app/pos/hooks/use-recovered-draft-payment";
import { usePosCart } from "@/app/pos/hooks/use-pos-cart";
import { loadCartSession, saveCartSession } from "@/app/pos/local/cart-session";
import { enqueueCheckout, getServerIdForLocal, listOutbox } from "@/app/pos/local/outbox";
import { enqueueRegisteredCheckout } from "@/app/pos/register/prepare-payment";
import { draftReplacementId } from "@/app/pos/draft-replacement";
import type { PosOutboxRow, CheckoutOutboxPayload } from "@/app/pos/local/types";

jest.mock("@/app/context/DisplayCurrencyContext", () => ({ useDisplayCurrency: () => ({ rates: {} }) }));
jest.mock("@/app/pos/operation-client", () => ({ fetchPosOrder: jest.fn() }));
jest.mock("@/app/pos/local/cart-session", () => ({ loadCartSession: jest.fn(), saveCartSession: jest.fn(), clearCartSession: jest.fn() }));
jest.mock("@/app/pos/local/outbox", () => ({ enqueueCheckout: jest.fn(), getServerIdForLocal: jest.fn(), listOutbox: jest.fn() }));
jest.mock("@/app/pos/local/location-permission-state", () => {
  const lease = () => ({ siteId: "site", userId: "cashier", role: "collaborator" });
  return { getPosPermissionLease: lease, requirePosPermission: lease, isPosPermissionCurrent: () => true };
});
const item = { id: "sku", site_id: "site", name: "Product", status: "active", kind: "product",
  availability_mode: "always", target_sale_price: 10, currency: "USD" } as CatalogItem;
const args = { siteId: "site", userId: "cashier", siteCurrency: "USD", catalogItems: [item], locations: [{ id: "loc" }],
  priceLists: [], priceListItems: [], preloadedTaxesByItem: {}, getTaxesForCart: jest.fn(), t: (key: string) => key };
const data: CheckoutOutboxPayload = { siteId: "site", userId: "cashier", clientMutationId: "original", source: "pos",
  fulfillment: "dine_in", originLocationId: "loc", lines: [{ catalogItemId: "sku", quantity: 2, unitPriceOverride: 1 }],
  payments: [{ method: "cash", paymentId: "old", amount: 2 }] };
const row: PosOutboxRow = { id: "row", siteId: "site", kind: "checkout", clientMutationId: "original", status: "failed",
  recoveryState: "rejected", payload: { kind: "checkout", data }, attempts: 1, createdAt: "", updatedAt: "" };
const replacement = draftReplacementId("site", "cashier", "original");
beforeEach(() => {
  jest.resetAllMocks();
  Object.defineProperty(navigator, "locks", { configurable: true, value: { request: (_: string, __: unknown, run: () => void) => run() } });
  jest.mocked(loadCartSession).mockResolvedValue({ cart: [], activeOrderId: "new", leadValue: null } as never);
  jest.mocked(saveCartSession).mockResolvedValue({} as never);
  jest.mocked(listOutbox).mockResolvedValue([row]);
  jest.mocked(getServerIdForLocal).mockResolvedValue(null);
});

async function setup() {
  const open = jest.fn();
  const view = renderHook(() => {
    const cartApi = usePosCart(args);
    const recover = useRecoveredDraftPayment({ ...args, cartApi, ready: cartApi.sessionReady,
      initiateCheckout: () => open(cartApi.rejectedDraftId, cartApi.total, cartApi.existingPaymentTotal) });
    return { cartApi, recover };
  });
  await waitFor(() => expect(view.result.current.cartApi.sessionReady).toBe(true));
  return { ...view, open };
}

it("refuses a stale payment prompt after another tab cancels the entire draft", async () => {
  const { result, open } = await setup();
  jest.mocked(listOutbox).mockResolvedValue([{ ...row, orderCancelled: true }]);
  expect(await result.current.recover(row, () => true)).toBe(false);
  expect(open).not.toHaveBeenCalled();
  expect(enqueueCheckout).not.toHaveBeenCalled();
});

it("reprices from the current catalog, saves the binding and opens once without charging", async () => {
  const { result, open } = await setup();
  await act(async () => {
    const recover = () => result.current.recover(row, () => true);
    expect(await Promise.all([recover(), recover()])).toEqual([true, false]);
  });
  expect(open).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledWith("original", 20, 0);
  expect(await result.current.recover(row, () => true)).toBe(false);
  expect(enqueueCheckout).not.toHaveBeenCalled();
  await waitFor(() => expect(saveCartSession).toHaveBeenCalledWith(expect.objectContaining({ rejectedDraftId: "original" })));
});

it("discards late queue reads after the review closes", async () => {
  const { result, open } = await setup();
  let current = true;
  jest.mocked(listOutbox).mockImplementationOnce(async () => { current = false; return [row]; });
  expect(await result.current.recover(row, () => current)).toBe(false);
  expect(result.current.cartApi.cart).toEqual([]);
  expect(open).not.toHaveBeenCalled();
});

it("refuses closed reviews, different cashiers, changed evidence, mappings and previously synced replacements", async () => {
  const { result, open } = await setup();
  const recover = result.current.recover;
  expect(await recover(row, () => false)).toBe(false);
  expect(await recover({ ...row, payload: { kind: "checkout", data: { ...data, userId: "other" } } }, () => true)).toBe(false);
  for (const patch of [{ recoveryState: "review_required" }, { resultSaleId: "sale" }, { resultOrderId: "order" }] as const) {
    jest.mocked(listOutbox).mockResolvedValueOnce([{ ...row, ...patch }]);
    expect(await recover(row, () => true)).toBe(false);
  }
  jest.mocked(getServerIdForLocal).mockResolvedValueOnce("mapped");
  expect(await recover(row, () => true)).toBe(false);
  jest.mocked(listOutbox).mockResolvedValueOnce([row, { ...row, status: "synced", clientMutationId: replacement }]);
  expect(await recover(row, () => true)).toBe(false);
  expect(result.current.cartApi.cart).toEqual([]);
  expect(open).not.toHaveBeenCalled();
});

it("fences a second tab under the register lock even after global session rotation and tender changes", async () => {
  const rows = [row];
  jest.mocked(listOutbox).mockResolvedValue(rows);
  jest.mocked(enqueueCheckout).mockImplementation(async (_, payload, checkoutCartSessionId) => {
    const stored: PosOutboxRow = { ...row, id: "next", payload: { kind: "checkout", data: payload },
      clientMutationId: payload.clientMutationId, recoveryState: undefined, checkoutCartSessionId, status: "pending" };
    rows.push(stored);
    return stored;
  });
  const readRegister = jest.fn().mockResolvedValue({ data: { location_id: "loc", id: "register" } });
  const submit = (amount: number) => enqueueRegisteredCheckout("site", { ...data, clientMutationId: replacement,
    payments: [{ method: "cash", amount }] }, undefined, undefined, { rejectedDraftId: "original", waitForConfirmation: false, readRegister });
  const next = await submit(20);
  expect(next.checkoutCartSessionId).toBe(`new:${replacement}`);
  expect(next.payload).toMatchObject({ data: { payments: [{ paymentId: expect.not.stringMatching(/^old$/) }] } });
  localStorage.clear();
  await expect(submit(15)).rejects.toThrow("replacement");
  next.status = "synced";
  await expect(submit(20)).rejects.toThrow("replacement");
  expect(enqueueCheckout).toHaveBeenCalledTimes(1);
  expect(readRegister).toHaveBeenCalledTimes(1);
});