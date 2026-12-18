import { act, render, screen, waitFor } from "@testing-library/react";
import { PosOrderReviewDialog } from "@/app/pos/components/PosOrderReviewDialog";
import { fetchPosOrder } from "@/app/pos/operation-client";
import { readReview } from "@/app/pos/local/read-queued-order-review";
import type { IdMapRow, PosOutboxRow } from "@/app/pos/local/types";

const mockGet = jest.fn();
const mockMap = jest.fn();
jest.mock("@/app/pos/local/db", () => ({ getPosDb: () => ({ outbox: { get: mockGet }, idMaps: { get: mockMap } }) }));
jest.mock("@/app/pos/operation-client", () => ({ fetchPosOrder: jest.fn() }));
jest.mock("@/app/pos/components/report-sync-issue", () => ({ reportSyncIssue: jest.fn() }));
jest.mock("@/app/context/DisplayCurrencyContext", () => ({ useDisplayCurrency: () => ({ formatPrice: String }) }));

const row: PosOutboxRow = { siteId: "shop", id: "attempt", kind: "update_order_notes", clientMutationId: "mutation",
  createdAt: "2026-12-01", updatedAt: "2026-12-01", attempts: 1, status: "failed", payload: {
    kind: "update_order_notes", data: { siteId: "shop", orderId: "local_order", clientMutationId: "mutation", notes: "Table by the window" },
  } };
const mapping: IdMapRow = { localId: "local_order", serverId: "real-order", siteId: "shop", kind: "order" };
beforeEach(() => {
  jest.clearAllMocks(); mockGet.mockResolvedValue(row); mockMap.mockResolvedValue(mapping);
});

it("opens the original queued note before the mapped server order responds, even if that read fails", async () => {
  let reject!: () => void;
  jest.mocked(fetchPosOrder).mockImplementationOnce(() => new Promise((_ok, fail) => { reject = fail; }));
  render(<PosOrderReviewDialog siteId="shop" rowId="attempt" orderId="stale-target" onOpenChange={() => {}} />);
  expect(await screen.findByText("Table by the window")).toBeVisible();
  expect(mockGet).toHaveBeenCalledWith("attempt");
  await waitFor(() => expect(fetchPosOrder).toHaveBeenCalledWith("shop", "real-order"));
  await act(async () => { reject(); });
  expect(screen.getByText("Table by the window")).toBeVisible();
  expect(screen.getByRole("alert")).toHaveTextContent("Unable to load POS order");
  expect(screen.queryByRole("button", { name: /payment|cancel operation/i })).not.toBeInTheDocument();
});

it.each([{ kind: "sale" }, { siteId: "elsewhere" }, { localId: "another-order" }, { serverId: "local_other" }])(
  "never follows an unrelated order mapping %o or falls back to the stale prop", async patch => {
    mockMap.mockResolvedValue({ ...mapping, ...patch });
    expect(await readReview("shop", "attempt", "stale-target")).toEqual({ row, order: null, error: null });
    expect(fetchPosOrder).not.toHaveBeenCalled();
  });

it("does not show a row from a different site or read its order", async () => {
  const publish = jest.fn();
  await expect(readReview("other-shop", "attempt", undefined, () => true, publish)).rejects.toThrow("Attempt unavailable");
  expect(publish).not.toHaveBeenCalled();
  expect(mockMap).not.toHaveBeenCalled();
  expect(fetchPosOrder).not.toHaveBeenCalled();
});