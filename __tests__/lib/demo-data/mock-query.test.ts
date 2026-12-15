import { applyNotFilter, applySelectEmbeds, getRowValue, matchesOrFilter, parseSelectEmbeds } from "@/lib/demo-data/mock-query"

describe("demo mock query embeds", () => {
  it("resolves JSON paths and nullable status predicates", () => {
    const row = { custom_data: { status: "pending", nested: { count: 2 } } }
    expect(getRowValue(row, "custom_data->>status")).toBe("pending")
    expect(getRowValue(row, "custom_data->nested->>count")).toBe("2")
    expect(getRowValue({}, "custom_data->>status")).toBeUndefined()
    const condition = "custom_data->>status.neq.pending,custom_data->>status.is.null"
    expect(matchesOrFilter(row, condition)).toBe(false)
    expect(matchesOrFilter({}, condition)).toBe(true)
    expect(matchesOrFilter({ custom_data: { status: "completed" } }, condition)).toBe(true)
  })

  it("parses alias, inner, fk hint, and nested embeds", () => {
    const embeds = parseSelectEmbeds(`
      *,
      category:record_categories(*),
      sales!inner (
        status,
        leads (id, name)
      ),
      locations!origin_location_id (name),
      parent:parent_id(name)
    `)

    expect(embeds.map((embed) => embed.alias)).toEqual([
      "category",
      "sales",
      "locations",
      "parent",
    ])
    expect(embeds[0].table).toBe("record_categories")
    expect(embeds[1].inner).toBe(true)
    expect(embeds[1].nested[0]).toMatchObject({ alias: "leads", table: "leads" })
    expect(embeds[2].hint).toBe("origin_location_id")
    expect(embeds[3].hint).toBe("parent_id")
    expect(embeds[3].table).toBe("")
  })

  it("attaches belongs-to and has-many relations", () => {
    const memory = {
      records: [{ id: "r1", category_id: "c1", title: "A" }],
      record_categories: [{ id: "c1", name: "Attendance" }],
      sale_orders: [{ id: "so1", sale_id: "s1" }],
      sale_order_items: [{ id: "i1", sale_order_id: "so1", name: "Coffee" }],
      sales: [{ id: "s1", lead_id: "l1", status: "completed" }],
      leads: [{ id: "l1", name: "Ada" }],
    }

    const records = applySelectEmbeds(
      memory.records,
      "records",
      "*, category:record_categories(*)",
      memory
    )
    expect(records[0].category.name).toBe("Attendance")

    const orders = applySelectEmbeds(
      memory.sale_orders,
      "sale_orders",
      "*, sale_order_items (*), sales (status, leads (name))",
      memory
    )
    expect(orders[0].sale_order_items[0].name).toBe("Coffee")
    expect(orders[0].sales.leads.name).toBe("Ada")
  })

  it("filters parent_id with not('parent_id', 'is', null)", () => {
    const rows = [
      { id: "parent", parent_id: null },
      { id: "variant", parent_id: "parent" },
    ]
    expect(applyNotFilter(rows, "parent_id", "is", null).map((row) => row.id)).toEqual(["variant"])
  })

  it("resolves a demo shipment's origin by the constraint hint", () => {
    const shipments = [{ origin_location_id: "loc-1" }, { origin_location_id: null }]
    const rows = applySelectEmbeds(
      shipments,
      "shipments",
      "*, locations!shipments_origin_location_id_fkey (name)",
      { locations: [{ id: "loc-1", name: "Warehouse" }] }
    )

    expect(rows.map((row) => row.locations)).toEqual([
      expect.objectContaining({ name: "Warehouse" }),
      null,
    ])
  })

  it("embeds journal entries onto journal lines via entry_id", () => {
    const memory = {
      journal_lines: [{ id: "l1", entry_id: "e1", account_code: "4000", debit: 0, credit: 80 }],
      journal_entries: [{ id: "e1", site_id: "demo-ecom-es-456", entry_date: "2026-08-20", source_type: "sale" }],
    }

    const lines = applySelectEmbeds(
      memory.journal_lines,
      "journal_lines",
      "account_code, debit, credit, journal_entries!inner(entry_date, source_type, site_id)",
      memory
    )

    expect(lines[0].journal_entries.site_id).toBe("demo-ecom-es-456")
    expect(getRowValue(lines[0], "journal_entries.entry_date")).toBe("2026-08-20")
  })
})
