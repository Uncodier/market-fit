import { finalizeCheckout } from "@/app/commerce/checkout-finalize"
import { ensurePublicAccessTokenForRecord } from "@/app/documents/public-token-store"
import { createAuthorizedShipment } from "@/app/shipments/create-shipment"
import { revalidatePath } from "next/cache"
import { bumpCacheEpoch } from "@/lib/redis/json-cache"
import { upsertSaleOrderItemsWithModifiers } from "@/app/commerce/checkout-order-items"
import { recordPosClientMutation } from "@/app/pos/actions/idempotency"
import { applySelfServiceInventoryRelease } from "@/app/commerce/self-service-inventory"
import { reconcileOrderLineInventory } from "@/app/commerce/order-line-inventory"
jest.mock("server-only", () => ({}))
jest.mock("@/app/commerce/order-line-inventory", () => ({ reconcileOrderLineInventory: jest.fn() }))

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }))
jest.mock("@/lib/redis/json-cache", () => ({ bumpCacheEpoch: jest.fn().mockResolvedValue(true) }))
jest.mock("@/app/commerce/self-service-inventory", () => ({ applySelfServiceInventoryRelease: jest.fn().mockResolvedValue([]) }))

jest.mock("@/app/commerce/checkout-order-items", () => ({
  upsertSaleOrderItemsWithModifiers: jest.fn().mockResolvedValue([]),
}))
jest.mock("@/app/commerce/checkout-reservations", () => ({
  syncCheckoutDropinReservations: jest.fn().mockResolvedValue(undefined),
}))
jest.mock("@/app/documents/public-token-store", () => ({
  ensurePublicAccessTokenForRecord: jest.fn().mockResolvedValue({
    token: "public-order-token",
  }),
}))
jest.mock("@/app/accounting/source-posting", () => ({
  tryPostSaleJournalWithClient: jest.fn().mockResolvedValue(undefined),
}))
jest.mock("@/app/commerce/entitlements", () => ({
  grantFromOrder: jest.fn(),
  syncSubscriptionEntitlements: jest.fn(),
}))
jest.mock("@/app/promotions/apply-promotion-to-order", () => ({
  applyPromotionToOrder: jest.fn(),
}))
jest.mock("@/app/shipments/create-shipment", () => ({
  createAuthorizedShipment: jest.fn().mockResolvedValue({ data: { id: "shipment-1" } }),
}))
jest.mock("@/app/pos/actions/idempotency", () => ({
  recordPosClientMutation: jest.fn(),
}))
jest.mock("@/app/quotations/quote-checkout", () => ({
  completeQuotationCheckout: jest.fn(),
}))
jest.mock("@/app/commerce/ensure-commerce-lead-converted", () => ({
  ensureCommerceLeadConverted: jest.fn(),
  isCommerceLeadSource: jest.fn().mockReturnValue(false),
}))

describe("finalizeCheckout", () => {
  beforeEach(() => {
    jest.clearAllMocks()
    jest.mocked(reconcileOrderLineInventory).mockResolvedValue({ reviewRequired: false,
      debitedQuantity: 0, restockedQuantity: 0, appliedQuantity: 0, skipped: false })
  })

  function posUpdateParams(): Parameters<typeof finalizeCheckout>[0] {
    type Query = { select: jest.Mock; in: jest.Mock; eq: jest.Mock; single: jest.Mock }
    const query: Query = {
      select: jest.fn((): Query => query),
      in: jest.fn().mockResolvedValue({ data: [], error: null }),
      eq: jest.fn((): Query => query),
      single: jest.fn().mockResolvedValue({ data: null, error: null }),
    }
    const client = { from: jest.fn(() => query) }
    return {
      supabase: client as never, supabaseAdmin: client as never,
      isAdmin: false, isStaffCheckout: true, source: "pos", siteId: "site-1",
      sale: { id: "sale-1" }, order: { id: "order-1" },
      effectiveExistingOrderId: "order-1",
      existingItems: [{ id: "removed-line", status: "new" }],
      lines: [], processedLines: [], intent: "send", isFullyPaid: false,
      orderInitialStatus: "pending", fulfillment: "dine_in", orderTotal: 0,
      quoteForAccept: null, activeQuotationClaim: null,
    }
  }

  it("invalidates lists and detail after a POS order's removed lines are persisted", async () => {
    const params = posUpdateParams()
    await finalizeCheckout(params)
    expect(upsertSaleOrderItemsWithModifiers).toHaveBeenCalledWith(expect.objectContaining({
      orderId: "order-1", existingOrderId: "order-1",
      existingItems: params.existingItems, processedLines: [], intent: "send",
    }))
    expect(bumpCacheEpoch).toHaveBeenCalledWith("order-data", "site-1")
    expect(revalidatePath).toHaveBeenCalledWith("/orders/order-1")
  })

  it("batches only product metadata and awaits each repeated-product stock decrement", async () => {
    const params = posUpdateParams()
    const events: string[] = []
    const metadataBatches: string[][] = []
    let stock = 10
    let releaseWrite: (() => void) | undefined
    let startedWrite: (() => void) | undefined
    const firstWriteStarted = new Promise<void>((resolve) => { startedWrite = resolve })
    const firstWriteGate = new Promise<void>((resolve) => { releaseWrite = resolve })
    const client = { from: jest.fn((table: string) => {
      let columns = ""
      if (table === "inventory_levels") throw new Error("Legacy stock access")
      const filters: Record<string, unknown> = {}
      const query = {
        select: (value: string) => { columns = value; return query },
        eq: (key: string, value: unknown) => { filters[key] = value; return query },
        in: async (_key: string, ids: string[]) => {
          if (columns === "id, track_inventory") {
            expect(filters.site_id).toBe("site-1")
            metadataBatches.push(ids)
            return { data: [
              { id: "sku", track_inventory: true },
              { id: "untracked", track_inventory: false },
            ], error: null }
          }
          return { data: [], error: null }
        },
        single: async () => {
          if (table === "settings") return { data: { commerce: { decrement_stock_on: "pay" } } }
          return { data: null }
        },
      }
      return query
    }), rpc: jest.fn(async (name: string, args: Record<string, unknown>) => {
      expect(name).toBe("apply_location_inventory_delta")
      expect(args).toEqual({ p_site_id: "site-1", p_catalog_item_id: "sku",
        p_location_id: "origin", p_delta: expect.any(Number), p_floor_zero: true })
      events.push(`delta:${args.p_delta}`)
      if (stock === 10) { startedWrite?.(); await firstWriteGate }
      stock = Math.max(0, stock + Number(args.p_delta))
      return { data: { quantity: stock }, error: null }
    }) }
    let finished = false
    const pending = finalizeCheckout({
      ...params, source: "sales", supabase: client as never,
      lines: [
        { catalogItemId: "sku", quantity: 2 },
        { catalogItemId: "untracked", quantity: 4 },
        { catalogItemId: "sku", quantity: 3 },
      ],
      finalOriginLocationId: "origin", orderInitialStatus: "completed",
    }).then((result) => { finished = true; return result })
    await firstWriteStarted
    expect(finished).toBe(false)
    expect(events).toEqual(["delta:-2"])
    expect(ensurePublicAccessTokenForRecord).not.toHaveBeenCalled()
    releaseWrite?.()
    await expect(pending).resolves.toEqual(expect.objectContaining({ success: true }))
    expect(events).toEqual(["delta:-2", "delta:-3"])
    expect(stock).toBe(5)
    expect(metadataBatches).toEqual([["sku", "untracked"]])
  })

  it("rejects a failed inventory RPC before advertising completion", async () => {
    const params = posUpdateParams()
    const query = { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(),
      single: jest.fn().mockResolvedValue({ data: { commerce: {} } }),
      in: jest.fn().mockResolvedValue({ data: [{ id: "sku", track_inventory: true }], error: null }) }
    const client = { from: jest.fn(() => query),
      rpc: jest.fn().mockResolvedValue({ data: null, error: { message: "denied" } }) }
    await expect(finalizeCheckout({ ...params, source: "sales", supabase: client,
      finalOriginLocationId: "origin", orderInitialStatus: "completed",
      lines: [{ catalogItemId: "sku", quantity: 2 }] })).rejects.toThrow("Failed to apply inventory delta")
    expect(client.rpc).toHaveBeenCalledTimes(1)
    expect(ensurePublicAccessTokenForRecord).not.toHaveBeenCalled()
    expect(client.from).not.toHaveBeenCalledWith("inventory_levels")
  })

  it("uses full persisted quantities for inventory receipts, not completed fulfillment credits", async () => {
    const query = { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(),
      single: jest.fn().mockResolvedValue({ data: { commerce: {} } }),
      in: jest.fn().mockResolvedValue({ data: [{ id: "extra", track_inventory: true }], error: null }) }
    const client = { from: jest.fn(() => query), rpc: jest.fn().mockResolvedValue({ data: { quantity: 0 }, error: null }) }
    jest.mocked(upsertSaleOrderItemsWithModifiers).mockResolvedValueOnce([
      { id: "host", quantity: 2, metadata: { completed_without_stock: true } },
      { id: "done-extra", quantity: 4, metadata: { completed_without_stock: true } },
      { id: "old", quantity: 2, status: "completed" },
      { id: "extra", quantity: 5, status: "preparing" },
    ])
    await finalizeCheckout({ ...posUpdateParams(), supabase: client,
      finalOriginLocationId: "origin", orderInitialStatus: "completed",
      lines: [{ catalogItemId: "host", quantity: 2, completedWithoutStock: true }],
      processedLines: [
        { catalog_item_id: "host", quantity: 2, completed_without_stock: true },
        { catalog_item_id: "done-extra", quantity: 4, completed_without_stock: true },
        { catalog_item_id: "old", quantity: 2, inventory_completed_quantity: 2 },
        { catalog_item_id: "extra", quantity: 5, inventory_completed_quantity: 3 },
      ] as never,
    })
    expect(client.rpc).not.toHaveBeenCalled()
    expect(reconcileOrderLineInventory).toHaveBeenCalledTimes(2)
    expect(reconcileOrderLineInventory).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ lineId: "old", targetQuantity: 2 }))
    expect(reconcileOrderLineInventory).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ lineId: "extra", targetQuantity: 5 }))
  })

  it("does not create a shipment or inventory movement for explicit completed items", async () => {
    const params = posUpdateParams()
    await finalizeCheckout({ ...params, fulfillment: "ship", finalOriginLocationId: "origin",
      resolvedUserId: "actor", orderInitialStatus: "completed",
      processedLines: [{ catalog_item_id: "sku", quantity: 2, completed_without_stock: true }] as never,
    })
    expect(createAuthorizedShipment).not.toHaveBeenCalled()
    expect(params.supabase.from).not.toHaveBeenCalledWith("inventory_levels")
  })

  it("ships unassigned lines regardless of completion while preserving explicit and already assigned lines", async () => {
    const rows = [
      { id: "ack", metadata: { client_line_key: "ack", completed_without_stock: true } },
      { id: "done", metadata: { client_line_key: "done" } },
      { id: "shipped", shipment_id: "previous-shipment", metadata: { client_line_key: "shipped" } },
      { id: "new", metadata: { client_line_key: "new" } },
    ]
    jest.mocked(upsertSaleOrderItemsWithModifiers).mockResolvedValueOnce(rows)
    await finalizeCheckout({ ...posUpdateParams(), fulfillment: "ship", finalOriginLocationId: "origin",
      resolvedUserId: "actor", orderInitialStatus: "completed", processedLines: [
        { client_line_key: "ack", quantity: 1, completed_without_stock: true },
        { client_line_key: "done", quantity: 1, inventory_completed_quantity: 1 },
        { client_line_key: "shipped", quantity: 1 },
        { client_line_key: "new", quantity: 1 },
      ] as never })
    expect(createAuthorizedShipment).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ itemIds: ["done", "new"] }))
  })

  it("allows confirmed collection while surfacing ambiguous legacy inventory", async () => {
    jest.mocked(upsertSaleOrderItemsWithModifiers).mockResolvedValueOnce([{ id: "legacy", quantity: 1, status: "completed" }])
    jest.mocked(reconcileOrderLineInventory).mockResolvedValueOnce({ reviewRequired: true,
      debitedQuantity: 0, restockedQuantity: 0, appliedQuantity: 0, skipped: false })
    const result = await finalizeCheckout({ ...posUpdateParams(), finalOriginLocationId: "origin", orderInitialStatus: "completed" })
    expect(result).toMatchObject({ success: true, inventoryReviewRequired: true })
  })

  it("derives ordinary public free completion from trusted payment state", async () => {
    await finalizeCheckout({ ...posUpdateParams(), publicCheckout: true, intent: "draft", isFullyPaid: true })
    expect(upsertSaleOrderItemsWithModifiers).toHaveBeenCalledWith(expect.objectContaining({ intent: "complete" }))
  })

  it("checkpoints required effects before creating the public token", async () => {
    const onReadyForPublicToken = jest.fn().mockResolvedValue(undefined)
    await finalizeCheckout({ ...posUpdateParams(), onReadyForPublicToken })
    expect(onReadyForPublicToken).toHaveBeenCalledTimes(1)
    expect(onReadyForPublicToken.mock.invocationCallOrder[0])
      .toBeGreaterThan(jest.mocked(upsertSaleOrderItemsWithModifiers).mock.invocationCallOrder[0])
  })

  it.each(["complete", "pay"] as const)("returns a kitchen ticket after full self-service POS %s", async (intent) => {
    const params = posUpdateParams()
    const released = { id: "line-1", name: "Product", catalog_item_id: "product", quantity: 1,
      status: "new", metadata: { client_line_key: "line", self_service: true } }
    jest.mocked(upsertSaleOrderItemsWithModifiers).mockResolvedValueOnce([released])
    jest.mocked(applySelfServiceInventoryRelease).mockResolvedValueOnce([released])
    const result = await finalizeCheckout({ ...params, intent, isFullyPaid: true,
      order: { id: "order-1", items: [{ metadata: { self_service: true } }] } as never,
      existingItems: [{ ...released, status: "draft" }] })
    expect(upsertSaleOrderItemsWithModifiers).toHaveBeenCalledWith(expect.objectContaining({ selfService: true, isFullyPaid: true }))
    expect(result.kitchenDelta).toMatchObject({ kind: "full", adds: [{ name: "Product", quantity: 1 }] })
  })

  it("does not return kitchen work for unpaid self-service POS send", async () => {
    const result = await finalizeCheckout({ ...posUpdateParams(), selfServiceLocationId: "location" })
    expect(result.kitchenDelta).toBeNull()
    expect(upsertSaleOrderItemsWithModifiers).toHaveBeenCalledWith(expect.objectContaining({ selfService: true, isFullyPaid: false }))
    expect(applySelfServiceInventoryRelease).not.toHaveBeenCalled()
  })

  it("uses persisted parent/modifier release snapshots for paid self-service inventory instead of cart parents", async () => {
    const params = posUpdateParams()
    const released = [{ id: "parent", catalog_item_id: "product", quantity: 1, status: "new", sent_at: "released" },
      { id: "extra", catalog_item_id: "modifier", quantity: 2, status: "new", sent_at: "released" }]
    jest.mocked(upsertSaleOrderItemsWithModifiers).mockResolvedValueOnce(released)
    jest.mocked(applySelfServiceInventoryRelease).mockResolvedValueOnce(released)
    await finalizeCheckout({ ...params, selfServiceLocationId: "location", finalOriginLocationId: "location",
      isFullyPaid: true, orderInitialStatus: "completed", intent: "draft" })
    expect(applySelfServiceInventoryRelease).toHaveBeenCalledWith(expect.objectContaining({
      client: params.supabaseAdmin, orderId: "order-1", siteId: "site-1",
    }))
  })

  it("does not treat failed line removal as a successful cache refresh", async () => {
    jest.mocked(upsertSaleOrderItemsWithModifiers).mockRejectedValueOnce(new Error("Removal failed"))
    await expect(finalizeCheckout(posUpdateParams())).rejects.toThrow("Removal failed")
    expect(bumpCacheEpoch).not.toHaveBeenCalled()
    expect(revalidatePath).not.toHaveBeenCalled()
  })
  it("stores the complete POS result only after required finalization and checks persistence", async () => {
    const checkpoint = jest.fn()
    const params = { ...posUpdateParams(), clientMutationId: "original-attempt", onPosFinalized: checkpoint }
    jest.mocked(recordPosClientMutation).mockResolvedValue({ data: {} } as never)
    const result = await finalizeCheckout(params)
    expect(recordPosClientMutation).toHaveBeenCalledWith(expect.objectContaining({
      clientMutationId: "original-attempt", result: expect.objectContaining({
        success: true, saleId: "sale-1", orderId: "order-1", publicAccessToken: "public-order-token",
      }),
    }))
    expect(jest.mocked(recordPosClientMutation).mock.invocationCallOrder[0]).toBeGreaterThan(
      jest.mocked(ensurePublicAccessTokenForRecord).mock.invocationCallOrder[0],
    )
    expect(result.success).toBe(true)
    jest.mocked(recordPosClientMutation).mockResolvedValueOnce({ data: null, error: "Unavailable" })
    await expect(finalizeCheckout(params)).rejects.toThrow("result could not be saved")
    expect(checkpoint).toHaveBeenCalledTimes(2)
    expect(checkpoint).toHaveBeenLastCalledWith(result)
  })
  it("does not advertise checkout completion if a required public-link step failed", async () => {
    jest.mocked(ensurePublicAccessTokenForRecord).mockResolvedValueOnce({ error: "Unavailable" })
    const checkpoint = jest.fn()
    await expect(finalizeCheckout({ ...posUpdateParams(), clientMutationId: "attempt", onPosFinalized: checkpoint })).rejects.toThrow("public order link")
    expect(checkpoint).not.toHaveBeenCalled()
    expect(recordPosClientMutation).not.toHaveBeenCalled()
  })

  it("uses authorized server paths for public checkout finalization", async () => {
    const userClient = {
      from: jest.fn((table: string) => {
        if (table !== "catalog_items") {
          throw new Error(`Unexpected user-scoped table access: ${table}`)
        }
        return {
          select: jest.fn(() => ({
            in: jest.fn().mockResolvedValue({ data: [], error: null }),
          })),
        }
      }),
    }
    const adminClient = {
      from: jest.fn((table: string) => {
        if (table !== "sale_orders") {
          throw new Error(`Unexpected service table access: ${table}`)
        }
        return {
          select: jest.fn(() => ({
            eq: jest.fn(() => ({
              single: jest.fn().mockResolvedValue({
                data: {
                  order_number: "ORD-100",
                  status: "completed",
                  total: 0,
                  currency: "USD",
                  created_at: "2026-09-18T00:00:00.000Z",
                  notes: null,
                  fulfillment_method: "none",
                },
                error: null,
              }),
            })),
          })),
        }
      }),
    }

    const result = await finalizeCheckout({
      supabase: userClient as never,
      supabaseAdmin: adminClient as never,
      isAdmin: false,
      isStaffCheckout: false,
      siteId: "site-1",
      source: "shop",
      lines: [{ catalogItemId: "item-1", quantity: 1 }],
      processedLines: [{
        catalog_item_id: "item-1",
        name: "Reservable Item",
        quantity: 1,
        unit_price: 0,
      }] as never,
      sale: { id: "sale-1" },
      order: { id: "order-1" },
      existingItems: [],
      intent: "complete",
      isFullyPaid: true,
      orderInitialStatus: "completed",
      fulfillment: "ship",
      finalOriginLocationId: "location-1",
      resolvedUserId: "buyer-1",
      shippingAddress: { line1: "123 Test Street" },
      quoteForAccept: null,
      activeQuotationClaim: null,
      orderTotal: 0,
    })

    expect(createAuthorizedShipment).toHaveBeenCalledWith(adminClient, expect.objectContaining({
      saleOrderId: "order-1",
    }))
    expect(ensurePublicAccessTokenForRecord).toHaveBeenCalledWith(
      adminClient,
      "sale_orders",
      "order-1"
    )
    expect(result).toEqual(expect.objectContaining({
      success: true,
      publicAccessToken: "public-order-token",
    }))
    expect(bumpCacheEpoch).toHaveBeenCalledWith("order-data", "site-1")
    expect(revalidatePath).toHaveBeenCalledWith("/orders")
    expect(revalidatePath).toHaveBeenCalledWith("/orders/order-1")
    expect(revalidatePath).toHaveBeenCalledWith("/order-lines")
    expect(jest.mocked(bumpCacheEpoch).mock.invocationCallOrder[0]).toBeGreaterThan(
      jest.mocked(upsertSaleOrderItemsWithModifiers).mock.invocationCallOrder[0],
    )
  })
})
