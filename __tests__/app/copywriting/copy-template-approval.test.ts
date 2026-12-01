/** @jest-environment node */
import { getCopyTemplateApproval } from "@/app/copywriting/actions"
import { createClient } from "@/lib/supabase/server"
import { readWorkspaceScreenScope } from "@/lib/permissions/workspace-screen-scope"
import { canAccessUnscopedSite } from "@/lib/permissions/location-boundary"

jest.mock("@/lib/supabase/server", () => ({ createClient: jest.fn() }))
jest.mock("@/lib/permissions/workspace-screen-scope", () => ({ readWorkspaceScreenScope: jest.fn() }))
jest.mock("@/lib/permissions/location-boundary", () => ({ canAccessUnscopedSite: jest.fn() }))

const site = "b576fa67-6e80-4d19-a273-0de8459048a7"
const id = "a365be64-82ea-41b3-b7de-b91d08d6957b"
const account = `AC${"1".repeat(32)}`
const body = "Hello,\n  Ana!"
const saved = { site_id: site, id, content: body, status: "approved", tags: ["whatsapp-template"] }
const context = { site_id: site, default_locale: "es-MX", whatsapp_status: "connected", whatsapp_account_sid: account, whatsapp_existingNumber: "+15550102030" }
const reference = { site_id: site, templated_body: body, account_sid: account, language: "es_MX", status: "approved", template_sid: `HX${"a".repeat(32)}` }
const from = jest.fn()
const select = jest.fn()
let tables: Record<string, Record<string, unknown>[]>
let unreadable: string | undefined

beforeEach(() => {
  jest.resetAllMocks()
  tables = { copywriting: [saved], settings: [context], whatsapp_templates: [reference] }
  unreadable = undefined
  from.mockImplementation((table: string) => {
    let rows = tables[table]
    return {
      select(fields: string) { select(table, fields); return this },
      eq(key: string, value: unknown) { rows = rows.filter(row => (key === "placeholder_map" ? JSON.stringify(row[key]) : row[key]) === value); return this },
      in(key: string, values: unknown[]) { rows = rows.filter(row => values.includes(row[key])); return this },
      limit(n: number) { rows = rows.slice(0, n); return this },
      maybeSingle: async () => unreadable === table ? { error: { code: "42501" } } : { data: rows[0] ?? null },
    }
  })
  jest.mocked(createClient).mockResolvedValue({ from, auth: { getUser: async () => ({ data: { user: { id: "actor" } } }) } })
  jest.mocked(readWorkspaceScreenScope).mockResolvedValue({ status: "ready", role: "marketing", blockedScreens: [], locationRestricted: false })
  jest.mocked(canAccessUnscopedSite).mockResolvedValue(true)
})

it("reads exact catalog evidence for an authorized read-only member, without reading copy approval or channel secrets", async () => {
  tables.copywriting = [{ ...saved, status: "draft", tags: [] }]
  await expect(getCopyTemplateApproval(site, id, body)).resolves.toBe("approved")
  expect(select).toHaveBeenCalledWith("copywriting", "content")
  expect(select).toHaveBeenCalledWith("settings", expect.stringContaining("whatsapp_account_sid:channels->whatsapp->account_sid"))
  expect(select.mock.calls[1][1]).not.toMatch(/access_token|auth_token|\*|(?:^|,)channels(?:,|$)/)
  expect(select).toHaveBeenCalledWith("whatsapp_templates", "template_sid")
})

it.each([
  { site_id: id }, { account_sid: `AC${"2".repeat(32)}` }, { language: "es" },
  { templated_body: "Hello, Ana!", original_message: body }, { status: "active" }, { status: "pending" }, { status: "rejected" },
])("does not infer approval from the copy when the catalog differs: %j", async change => {
  tables.whatsapp_templates = [{ ...reference, ...change }]
  await expect(getCopyTemplateApproval(site, id)).resolves.toBe("missing")
})

it.each([{ site_id: id }, { id: site }])("does not probe the catalog for a missing or foreign copy: %j", async change => {
  tables.copywriting = [{ ...saved, ...change }]
  await expect(getCopyTemplateApproval(site, id)).resolves.toBe("missing")
  expect(from.mock.calls).toEqual([["copywriting"]])
})

it("does not approve a stale picker selection", async () => {
  await expect(getCopyTemplateApproval(site, id, body.toUpperCase())).resolves.toBe("unverified")
  expect(from.mock.calls).toEqual([["copywriting"]])
})

it("binds repeated named placeholders by canonical path, order and exact surrounding text", async () => {
  const text = "Hello {{ name }},\n{{lead.company}} welcomes {{lead.name}}!"
  tables.copywriting = [{ ...saved, content: text }]
  const numbered = { ...reference, templated_body: "Hello {{1}},\n{{2}} welcomes {{1}}!" }
  tables.whatsapp_templates = [{ ...numbered, placeholder_map: ["lead.name", "lead.company"] }]
  await expect(getCopyTemplateApproval(site, id, text)).resolves.toBe("approved")
  for (const map of [null, [], ["lead.company", "lead.name"], ["lead.name", "lead.company", "lead.email"]]) {
    tables.whatsapp_templates = [{ ...numbered, original_message: text, placeholder_map: map }]
    await expect(getCopyTemplateApproval(site, id, text)).resolves.toBe("missing")
  }
})

it.each(["Hello {{1}}!", "Hello {{name", "Hello {{}}!"])("does not guess the binding for %s", async text => {
  tables.copywriting = [{ ...saved, content: text }]
  await expect(getCopyTemplateApproval(site, id)).resolves.toBe("unverified")
  expect(from).not.toHaveBeenCalledWith("whatsapp_templates")
})

it.each([{ site_id: id }, { default_locale: "??" }, { whatsapp_existingNumber: "" }, { whatsapp_enabled: false },
  { whatsapp_license_suspended: true }, { whatsapp_disabled: true }, { whatsapp_status: "pending" }, { whatsapp_account_sid: null }])(
  "cannot resolve catalog context: %j", async change => {
    tables.settings = [{ ...context, ...change }]
    await expect(getCopyTemplateApproval(site, id)).resolves.toBe("unverified")
    expect(from).not.toHaveBeenCalledWith("whatsapp_templates")
  })

it("also scopes to configured agent WhatsApp and the worker's default language", async () => {
  tables.settings = [{ site_id: site, default_locale: null, agent_whatsapp_account_sid: account, agent_whatsapp_status: "synced", agent_whatsapp_from_number: "+15550102030" }]
  tables.whatsapp_templates = [{ ...reference, language: "en" }]
  await expect(getCopyTemplateApproval(site, id)).resolves.toBe("approved")
})

it.each(["copywriting", "settings", "whatsapp_templates"])("distinguishes unreadable %s from absence", async table => {
  unreadable = table
  await expect(getCopyTemplateApproval(site, id)).resolves.toBe("unverified")
})

it("does not approve malformed provider references", async () => {
  tables.whatsapp_templates = [{ ...reference, template_sid: "draft" }]
  await expect(getCopyTemplateApproval(site, id)).resolves.toBe("unverified")
})

it("never treats a demo fixture as provider evidence", async () => {
  jest.mocked(createClient).mockResolvedValueOnce({ _isDemo: true, from, auth: { getUser: async () => ({ data: { user: { id: "demo" } } }) } })
  await expect(getCopyTemplateApproval(site, id)).resolves.toBe("unverified")
  expect(from).not.toHaveBeenCalled()
})

it("checks identifiers, site membership, screen access and location scope before looking up copy", async () => {
  await expect(getCopyTemplateApproval(site, "invalid")).rejects.toThrow()
  await expect(getCopyTemplateApproval("invalid", id)).rejects.toThrow()
  expect(createClient).not.toHaveBeenCalled()
  jest.mocked(readWorkspaceScreenScope).mockResolvedValueOnce({ status: "denied" })
    .mockResolvedValueOnce({ status: "ready", role: "marketing", blockedScreens: ["copywriting"], locationRestricted: false })
  jest.mocked(canAccessUnscopedSite).mockResolvedValue(false)
  for (let i = 0; i < 3; i++) await expect(getCopyTemplateApproval(site, id)).rejects.toThrow("denied")
  expect(from).not.toHaveBeenCalled()
})