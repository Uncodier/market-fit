import { createClient } from "../../lib/supabase/server"
import {
  getRecords,
  getRecordById,
  getHistoricalRelatedRecords,
  updateRecord,
  createRecord,
  createRecordCategory,
  getManyLinkCapability,
  updateRecordCategory,
} from "@/app/records/actions"

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }))
jest.mock("next/server", () => ({ after: jest.fn() }))
jest.mock("@/app/records/lib/record-embedding-worker", () => ({
  processRecordEmbeddingsById: jest.fn(),
}))
jest.mock("../../lib/supabase/server", () => ({
  createClient: jest.fn(),
}))

const recordId = "00000000-0000-4000-8000-000000000100"
const categoryId = "00000000-0000-4000-8000-000000000200"
const siteId = "00000000-0000-4000-8000-000000000300"

describe("record action authorization", () => {
  beforeEach(() => {
    jest.clearAllMocks()
    jest.spyOn(console, "error").mockImplementation(() => undefined)
  })

  afterEach(() => jest.restoreAllMocks())

  it.each(["demo", "anonymous", "signed out"])("denies creating either kind of document block for a %s session", async mode => {
    const from = jest.fn(), rpc = jest.fn()
    jest.mocked(createClient).mockResolvedValue({ _isDemo: mode === "demo", from, rpc,
      auth: { getUser: async () => ({ data: { user: mode === "signed out" ? null : { id: "actor", is_anonymous: mode === "anonymous" } } }) },
    } as never)
    expect(await createRecordCategory({ site_id: siteId, parent_category_id: categoryId, name: "New child" })).toHaveProperty("error")
    expect(await createRecord({ site_id: siteId, category_id: categoryId, title: "New entry" })).toHaveProperty("error")
    expect(from).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()
  })

  it("blocks enabling or disabling multiselect before the compatible database guard is installed", async () => {
    const field = { id: "tags", type: "select", name: "Tags", options: ["Open"], multiple: true }
    const version = "2026-11-10T00:00:00Z"
    const rpc = jest.fn().mockResolvedValue({ data: null, error: { code: "PGRST202" } })
    const query = { insert: jest.fn(), update: jest.fn(), select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(),
      maybeSingle: jest.fn().mockResolvedValue({ data: { site_id: siteId, updated_at: version, template_fields: [field] } }) }
    jest.mocked(createClient).mockResolvedValue({ rpc, from: () => query,
      auth: { getUser: async () => ({ data: { user: { id: "actor" } } }) } } as never)
    expect((await createRecordCategory({ site_id: siteId, name: "Updates", template_fields: [field] })).error).toMatch(/Multiple selections are unavailable/)
    expect((await updateRecordCategory(categoryId, { template_fields: [{ ...field, multiple: false }] }, version)).error).toMatch(/Multiple selections are unavailable/)
    expect(rpc.mock.calls).toEqual([["records_multiselect_ready_v1"], ["records_multiselect_ready_v1"]])
    expect(query.insert).not.toHaveBeenCalled()
    expect(query.update).not.toHaveBeenCalled()
  })

  it.each([
    { data: null, error: { code: "PGRST202" } }, { data: false, error: null },
    { data: "true", error: null }, { data: true, error: { code: "42501" } },
  ])("blocks both category schema writes unless the authenticated RPC returns exactly true: %j", async response => {
    const version = "2026-11-10T00:00:00Z"
    const template_fields = [{ id: "link", type: "relation", name: "Link", relationCardinality: "many" as const }]
    const query = { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), insert: jest.fn(), update: jest.fn(),
      maybeSingle: jest.fn().mockResolvedValue({ data: { site_id: siteId, updated_at: version, template_fields: [] } }) }
    const rpc = jest.fn().mockResolvedValue(response)
    jest.mocked(createClient).mockResolvedValue({ rpc, from: () => query,
      auth: { getUser: async () => ({ data: { user: { id: "actor" } } }) } } as never)
    expect((await createRecordCategory({ site_id: siteId, name: "Links", template_fields })).error).toMatch(/Multiple links are unavailable/)
    expect((await updateRecordCategory(categoryId, { template_fields }, version)).error).toMatch(/Multiple links are unavailable/)
    expect(rpc).toHaveBeenCalledTimes(2)
    expect(query.insert).not.toHaveBeenCalled()
    expect(query.update).not.toHaveBeenCalled()
  })

  it.each(["many", "one"] as const)("admits a verified %s configuration and skips the probe for single links", async relationCardinality => {
    const rpc = jest.fn().mockResolvedValue({ data: true, error: null })
    const insert = jest.fn().mockReturnValue({ select: () => ({ single: async () => ({ data: { id: categoryId } }) }) })
    jest.mocked(createClient).mockResolvedValue({ rpc, from: () => ({ insert }),
      auth: { getUser: async () => ({ data: { user: { id: "actor" } } }) } } as never)
    expect(await createRecordCategory({ site_id: siteId, name: "Links",
      template_fields: [{ id: "link", type: "relation", name: "Link", relationCardinality }] })).toEqual({ category: { id: categoryId } })
    expect(rpc).toHaveBeenCalledTimes(relationCardinality === "many" ? 1 : 0)
  })

  it("reports unavailable on sign-out and transport failure without granting a cached capability", async () => {
    const rpc = jest.fn().mockRejectedValue(new Error("Offline"))
    const getUser = jest.fn().mockResolvedValueOnce({ data: { user: null } }).mockResolvedValueOnce({ data: { user: { id: "actor" } } })
    jest.mocked(createClient).mockResolvedValue({ rpc, auth: { getUser } } as never)
    expect(await getManyLinkCapability()).toBe(false)
    expect(rpc).not.toHaveBeenCalled()
    expect(await getManyLinkCapability()).toBe(false)
    expect(rpc).toHaveBeenCalledWith("records_many_links_ready_v1")
  })

  it("uses the authenticated history RPC with no client-supplied site or shape", async () => {
    const fieldName = "Projects (current)"
    const rpc = jest.fn(() => ({ order: jest.fn().mockResolvedValue({ data: [] }) }))
    jest.mocked(createClient).mockResolvedValue({ rpc,
      auth: { getUser: jest.fn().mockResolvedValue({ data: { user: { id: "actor" } } }) } } as never)
    expect(await getHistoricalRelatedRecords(categoryId, fieldName, recordId)).toEqual({ records: [], error: null })
    expect(rpc).toHaveBeenCalledWith("record_relation_history_page", { p_category_id: categoryId,
      p_after_id: null, p_field: fieldName, p_target_id: recordId })
  })

  it("rejects record reads before querying when there is no user", async () => {
    const from = jest.fn()
    ;(createClient as jest.Mock).mockResolvedValue({
      auth: {
        getUser: jest.fn().mockResolvedValue({ data: { user: null }, error: null }),
      },
      from,
    })

    const result = await getRecords("00000000-0000-4000-8000-000000000300")
    expect(result.error).toBe("Not authenticated")
    expect(from).not.toHaveBeenCalled()
  })

  it.each([null, undefined, { message: 42 }])(
    "returns the existing error response when client creation rejects with %p",
    async (error) => {
      jest.mocked(createClient).mockRejectedValueOnce(error)

      await expect(getRecords("00000000-0000-4000-8000-000000000300"))
        .resolves.toEqual({ records: null, error: "Failed to fetch records" })
    },
  )

  it("allows a validated category change through the authenticated client", async () => {
    const query: { eq: jest.Mock; is: jest.Mock; select: jest.Mock; single: jest.Mock; maybeSingle: jest.Mock } = {
      eq: jest.fn(() => query),
      is: jest.fn(() => query),
      select: jest.fn(() => query),
      single: jest.fn().mockResolvedValue({
        data: { id: recordId, category_id: categoryId },
        error: null,
      }),
      maybeSingle: jest.fn()
        .mockResolvedValueOnce({ data: { site_id: siteId, category_id: categoryId, data: {}, relations: {}, status: "draft", updated_at: "2026-11-10T00:00:00Z" }, error: null })
        .mockResolvedValueOnce({ data: { id: categoryId, template_fields: [] }, error: null })
        .mockResolvedValueOnce({ data: { id: recordId, updated_at: "2026-11-10T00:00:01Z" }, error: null }),
    }
    const rpc = jest.fn(() => query)
    ;(createClient as jest.Mock).mockResolvedValue({
      auth: {
        getUser: jest.fn().mockResolvedValue({ data: { user: { id: "user-1" } }, error: null }),
      },
      from: jest.fn(() => query),
      rpc,
    })

    const result = await updateRecord(recordId, { category_id: categoryId }, "2026-11-10T00:00:00Z")
    expect(result.error).toBeUndefined()
    expect(rpc).toHaveBeenCalledWith("save_record_at_template", {
      p_record_id: recordId, p_site_id: siteId, p_category_id: categoryId,
      p_updated_at: "2026-11-10T00:00:00Z", p_template_fields: [], p_changes: {},
    })
  })

  it("rejects record creation with an invalid configured field before insertion", async () => {
    const rpc = jest.fn()
    const query: { eq: jest.Mock; is: jest.Mock; select: jest.Mock; maybeSingle: jest.Mock } = {
      select: jest.fn(() => query), eq: jest.fn(() => query), is: jest.fn(() => query),
      maybeSingle: jest.fn().mockResolvedValue({ data: { template_fields: [
        { id: "quantity", name: "quantity", type: "number", min: 0 },
      ] }, error: null }),
    }
    jest.mocked(createClient).mockResolvedValue({
      auth: { getUser: jest.fn().mockResolvedValue({ data: { user: { id: "user" } }, error: null }) },
      from: jest.fn(() => query),
      rpc,
    } as never)
    const result = await createRecord({ site_id: siteId, category_id: categoryId, title: "Batch", data: { quantity: -1 } })
    expect(result.error).toMatch(/minimum/)
    expect(rpc).not.toHaveBeenCalled()
  })

  it("rejects unknown writable fields in category metadata updates", async () => {
    const from = jest.fn()
    jest.mocked(createClient).mockResolvedValue({ from } as never)
    const result = await updateRecordCategory(categoryId, { site_id: siteId }, "2026-11-10T00:00:00Z")
    expect(result.error).toBeTruthy()
    expect(from).not.toHaveBeenCalled()
  })

  it("rejects creation with a primary date that points to a non-date field", async () => {
    const from = jest.fn()
    jest.mocked(createClient).mockResolvedValue({
      auth: { getUser: jest.fn().mockResolvedValue({ data: { user: { id: "user" } } }) }, from,
    } as never)
    const result = await createRecordCategory({ site_id: siteId, name: "Measurements",
      template_fields: [{ id: "count", name: "Count", type: "number" }], primary_date_field_id: "count" })
    expect(result.error).toMatch(/Choose a date field/)
    expect(from).not.toHaveBeenCalled()
  })

  it("archives the omitted primary date and falls back to creation date in the same write", async () => {
    const version = "2026-11-10T00:00:00Z"
    const date = { id: "day", name: "Day", type: "date" }
    const saved = { template_fields: [{ ...date, hidden: true, required: false }], primary_date_field_id: null }
    const query: { select: jest.Mock; eq: jest.Mock; update: jest.Mock; maybeSingle: jest.Mock } = {
      select: jest.fn(() => query), eq: jest.fn(() => query), update: jest.fn(() => query),
      maybeSingle: jest.fn().mockResolvedValueOnce({ data: { site_id: siteId, updated_at: version,
        primary_date_field_id: "day", template_fields: [date] } }).mockResolvedValueOnce({ data: saved }),
    }
    jest.mocked(createClient).mockResolvedValue({
      auth: { getUser: jest.fn().mockResolvedValue({ data: { user: { id: "user" } } }) }, from: jest.fn(() => query),
    } as never)
    expect(await updateRecordCategory(categoryId, { template_fields: [] }, version)).toEqual({ category: saved })
    expect(query.update).toHaveBeenCalledWith(saved)
  })

  it("projects out hidden values on read and preserves them when saving other properties", async () => {
    const version = "2026-11-10T00:00:00Z"
    const visible = { id: "copies", name: "Copies", type: "number" }
    const template_fields = [visible, { id: "day", name: "Day", type: "date", hidden: true, required: false },
      { id: "links", name: "Links", type: "relation", relationTarget: "record", relationCardinality: "many", hidden: true, required: false }]
    const stored = { id: recordId, site_id: siteId, category_id: categoryId, updated_at: version,
      data: { Copies: 1, Day: "2026-11-10" }, relations: { Links: [recordId] }, status: "published" }
    const query = {
      select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), is: jest.fn().mockReturnThis(),
      single: jest.fn().mockResolvedValue({ data: { ...stored, category: { template_fields } } }),
      maybeSingle: jest.fn().mockResolvedValueOnce({ data: stored }).mockResolvedValueOnce({ data: { template_fields } })
        .mockResolvedValueOnce({ data: { ...stored, data: { ...stored.data, Copies: 2 } } }),
    }
    const rpc = jest.fn(() => query)
    jest.mocked(createClient).mockResolvedValue({ from: () => query, rpc,
      auth: { getUser: async () => ({ data: { user: { id: "actor" } } }) } } as never)
    const opened = await getRecordById(recordId)
    expect(opened.record?.category?.template_fields).toEqual([visible])
    expect(opened.record?.data).toEqual({ Copies: 1 })
    expect(opened.record?.relations).toEqual({})
    const result = await updateRecord(recordId, { data: { Copies: 2 }, relations: {} }, version)
    expect(result.record?.data).toEqual({ Copies: 2 })
    expect(result.record?.relations).toEqual({})
    expect(rpc).toHaveBeenCalledWith("save_record_at_template", expect.objectContaining({ p_template_fields: template_fields,
      p_changes: { data: { Copies: 2, Day: "2026-11-10" }, relations: { Links: [recordId] } } }))
  })

  it.each(["stale tab", "late concurrent write", "concurrent template edit", "transient lock"])("classifies a %s without overwriting the newer version", async (scenario) => {
    const version = "2026-11-10T00:00:00.123456Z"
    const query = {
      select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), is: jest.fn().mockReturnThis(),
      update: jest.fn().mockReturnThis(),
      maybeSingle: jest.fn()
        .mockResolvedValueOnce({ data: { site_id: siteId, category_id: categoryId, data: {}, relations: {}, status: "draft",
          updated_at: scenario === "stale tab" ? "2026-11-10T00:00:00.123457Z" : version }, error: null })
        .mockResolvedValueOnce({ data: { template_fields: [] }, error: null })
        .mockResolvedValueOnce({ data: null, error: scenario === "concurrent template edit" ? { code: "40001" }
          : scenario === "transient lock" ? { code: "55P03" } : null }),
    }
    const rpc = jest.fn(() => query)
    jest.mocked(createClient).mockResolvedValue({
      auth: { getUser: jest.fn().mockResolvedValue({ data: { user: { id: "user" } }, error: null }) },
      from: jest.fn(() => query),
      rpc,
    } as never)
    expect(await updateRecord(recordId, { title: "Stale title" }, version))
      .toMatchObject(scenario === "transient lock" ? { retryable: true } : { conflict: true })
    if (scenario === "stale tab") expect(rpc).not.toHaveBeenCalled()
    else expect(rpc).toHaveBeenCalledWith("save_record_at_template", expect.objectContaining({ p_updated_at: version }))
  })

  it("conditions the category update on the version originally opened by the editor", async () => {
    const version = "2026-11-10T00:00:00.123456Z"
    const query = {
      select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), update: jest.fn().mockReturnThis(),
      maybeSingle: jest.fn()
        .mockResolvedValueOnce({ data: { site_id: siteId, template_fields: [], updated_at: version } })
        .mockResolvedValueOnce({ data: null, error: null }),
    }
    jest.mocked(createClient).mockResolvedValue({
      auth: { getUser: jest.fn().mockResolvedValue({ data: { user: { id: "user" } } }) },
      from: jest.fn(() => query),
    } as never)
    expect(await updateRecordCategory(categoryId, { template_fields: [] }, version)).toMatchObject({ conflict: true })
    expect(query.eq).toHaveBeenCalledWith("updated_at", version)
  })

  it.each(["## Category notes", null])("updates only the category Markdown (%s)", async (markdown) => {
    const version = "2026-11-10T00:00:00.123456Z"
    const category = { id: categoryId, content_markdown: markdown }
    const query: { select: jest.Mock; eq: jest.Mock; update: jest.Mock; maybeSingle: jest.Mock } = {
      select: jest.fn(() => query), eq: jest.fn(() => query), update: jest.fn(() => query),
      maybeSingle: jest.fn().mockResolvedValue({ data: category, error: null }),
    }
    jest.mocked(createClient).mockResolvedValue({
      auth: { getUser: jest.fn().mockResolvedValue({ data: { user: { id: "user" } } }) },
      from: jest.fn(() => query),
    } as never)
    expect(await updateRecordCategory(categoryId, { content_markdown: markdown }, version)).toEqual({ category })
    expect(query.update).toHaveBeenCalledWith({ content_markdown: markdown })
    expect(query.eq).toHaveBeenCalledWith("id", categoryId)
    expect(query.eq).toHaveBeenCalledWith("updated_at", version)
  })

  it("rejects Markdown beyond the size limit before accessing Supabase", async () => {
    expect((await updateRecordCategory(categoryId, { content_markdown: "x".repeat(12_001) },
      "2026-11-10T00:00:00Z")).error).toBeTruthy()
    expect(createClient).not.toHaveBeenCalled()
  })

  it.each([undefined, "invalid"])("rejects a missing or invalid expected version (%s)", async (version) => {
    const result = await updateRecord(recordId, { title: "Title" }, version as string)
    expect(result.error).toBeTruthy()
    expect(createClient).not.toHaveBeenCalled()
  })
})
