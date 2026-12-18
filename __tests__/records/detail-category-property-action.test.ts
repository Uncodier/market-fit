import { changeRecordCategoryProperty } from "@/app/records/[id]/category-property-action"
import { updateRecordCategory } from "@/app/records/actions"
import { createClient } from "@/lib/supabase/server"
import { userCanOnSite } from "@/lib/permissions/site-access"
import type { RecordCategoryPropertyChange } from "@/app/records/lib/category-property-change"

jest.mock("@/lib/supabase/server", () => ({ createClient: jest.fn() }))
jest.mock("@/lib/permissions/site-access", () => ({ userCanOnSite: jest.fn() }))
jest.mock("@/app/records/actions", () => ({ updateRecordCategory: jest.fn() }))

const recordId = "00000000-0000-4000-8000-000000000101"
const categoryId = "00000000-0000-4000-8000-000000000102"
const siteId = "00000000-0000-4000-8000-000000000103"
const version = "2026-12-16T23:00:00Z"
const newVersion = "2026-12-16T23:00:01Z"
const due = { id: "due", name: "old_key", type: "date", required: true }
const archived = { id: "retired", name: "secret", type: "text", hidden: true, required: false }
const cost = { id: "cost", name: "price", label: "Price", type: "number", min: 0 }
const category = { site_id: siteId, id: categoryId, template_fields: [due, archived, cost], updated_at: version }
const row = { site_id: siteId, category_id: categoryId, record_can_edit: true, category }
const auth = jest.fn()
const query = { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), maybeSingle: jest.fn() }
const client = { auth: { getUser: auth }, from: jest.fn(() => query) }
const apply = (change: RecordCategoryPropertyChange) => changeRecordCategoryProperty(recordId, categoryId, version, change)
const rename = { kind: "rename", fieldId: due.id, label: "Due date" } as const

beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(createClient).mockResolvedValue(client)
  auth.mockResolvedValue({ data: { user: { id: "actor" } } })
  query.maybeSingle.mockResolvedValue({ data: row })
  jest.mocked(userCanOnSite).mockResolvedValue(true)
  jest.mocked(updateRecordCategory).mockImplementation(async (_id, update) => ({ category: { ...category, ...update, updated_at: newVersion } }))
})

it("renames a shared property without changing its storage key, constraints or hidden fields", async () => {
  const changed = { ...due, label: "Due date" }
  expect(await apply(rename)).toEqual({ category: { ...category, updated_at: newVersion, template_fields: [changed, cost] } })
  expect(query.eq).toHaveBeenCalledWith("id", recordId)
  expect(userCanOnSite).toHaveBeenCalledWith(client, siteId, "update")
  expect(updateRecordCategory).toHaveBeenCalledWith(categoryId, { template_fields: [changed, archived, cost] }, version)
})

it("moves just the visible properties; a hidden field retains its slot and contract", async () => {
  await apply({ kind: "move", fieldId: cost.id, targetId: due.id, placement: "before" })
  expect(updateRecordCategory).toHaveBeenCalledWith(categoryId, { template_fields: [cost, archived, due] }, version)
})

it("adds a select using a fresh storage key and preserves exact option labels and colors", async () => {
  const settings = { options: ["Red, white", "Blue"], optionColors: [{ value: "Blue", color: "#112233" }], multiple: true }
  await apply({ kind: "add", label: " Tags ", fieldType: "select", ...settings })
  expect(updateRecordCategory).toHaveBeenCalledWith(categoryId, { template_fields: [due, archived, cost, {
    id: expect.any(String), name: expect.stringMatching(/^property_[0-9a-f]{32}$/), type: "select", label: "Tags", ...settings,
  }] }, version)
})

it.each(["anonymous", "missing record", "different category", "different workspace", "read only", "shared reader", "stale version", "demo"])("refuses to write for %s", async reason => {
  if (reason === "anonymous") auth.mockResolvedValue({ data: { user: { is_anonymous: true } } })
  if (reason === "demo") jest.mocked(createClient).mockResolvedValue({ ...client, _isDemo: true })
  if (reason === "missing record") query.maybeSingle.mockResolvedValue({ data: null })
  if (reason === "different category") query.maybeSingle.mockResolvedValue({ data: { ...row, category_id: "different" } })
  if (reason === "different workspace") query.maybeSingle.mockResolvedValue({ data: { ...row, site_id: "different" } })
  if (reason === "read only") jest.mocked(userCanOnSite).mockResolvedValue(false)
  if (reason === "shared reader") query.maybeSingle.mockResolvedValue({ data: { ...row, record_can_edit: false } })
  if (reason === "stale version") query.maybeSingle.mockResolvedValue({ data: { ...row, category: { ...category, updated_at: newVersion } } })
  expect(await apply(rename)).toHaveProperty("error")
  expect(updateRecordCategory).not.toHaveBeenCalled()
})

it("rejects a hidden target, duplicate label and caller-supplied storage key", async () => {
  for (const change of [{ ...rename, fieldId: archived.id }, { ...rename, label: cost.label }, { ...rename, name: "overwrite" }]) {
    expect(await apply(change)).toHaveProperty("error")
  }
  expect(updateRecordCategory).not.toHaveBeenCalled()
})

it("does not replay a concurrent write", async () => {
  jest.mocked(updateRecordCategory).mockResolvedValue({ error: "Conflict", conflict: true })
  expect(await apply(rename)).toEqual({ error: expect.stringMatching(/reload/i) })
  expect(updateRecordCategory).toHaveBeenCalledTimes(1)
})