/** @jest-environment node */
import { getCommerceSettings, updateCommerceSettings } from "@/app/settings/commerce-actions"
import { createClient } from "@/lib/supabase/server"
import { readWorkspaceScreenScope } from "@/lib/permissions/workspace-screen-scope"
import { userCanOnSite } from "@/lib/permissions/site-access"

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }))
jest.mock("@/lib/supabase/server", () => ({ createClient: jest.fn() }))
jest.mock("@/lib/permissions/workspace-screen-scope", () => ({ readWorkspaceScreenScope: jest.fn() }))
jest.mock("@/lib/permissions/site-access", () => ({ userCanOnSite: jest.fn() }))

const site = "11111111-1111-4111-8111-111111111111"
const scope = { status: "ready", role: "collaborator", blockedScreens: [], locationRestricted: false } as const
const policies = { stock_shortage_policy: "warn", default_availability_mode: "inventory", decrement_stock_on: "order_complete" } as const
const db = {
  auth: { getUser: async () => ({ data: { user: { id: "actor" } } }) },
  from: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(),
  update: jest.fn().mockReturnThis(), single: jest.fn(),
}

beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(createClient).mockResolvedValue(db as never)
  jest.mocked(readWorkspaceScreenScope).mockResolvedValue({ ...scope, blockedScreens: [] })
  jest.mocked(userCanOnSite).mockResolvedValue(true)
  db.single.mockResolvedValue({ data: { commerce: { unrelated: 42 } }, error: null })
})

it("reads the original policy defaults and keeps unrelated commerce fields on save", async () => {
  expect(await getCommerceSettings(site)).toEqual({ canEdit: true, policies: {
    stock_shortage_policy: "allow", default_availability_mode: "manual", decrement_stock_on: "ship",
  } })
  await updateCommerceSettings(site, policies)
  expect(db.update).toHaveBeenCalledWith({ commerce: { unrelated: 42, ...policies } })
  expect(db.eq).toHaveBeenLastCalledWith("site_id", site)
})

it("does not read the settings row for a blocked screen", async () => {
  jest.mocked(readWorkspaceScreenScope).mockResolvedValue({ ...scope, blockedScreens: ["commerceSettings"] })
  await expect(getCommerceSettings(site)).rejects.toThrow("access denied")
  expect(db.from).not.toHaveBeenCalled()
})

it.each(["demo-ecom-es-456", "demo-habituall", "demo-saas-en-123"])("keeps %s read-only without contacting a live site", async demo => {
  const result = await getCommerceSettings(demo)
  expect(result.canEdit).toBe(false)
  expect(result.policies.default_availability_mode).toBe(demo === "demo-ecom-es-456" ? "inventory" : "always")
  await expect(updateCommerceSettings(demo, policies)).rejects.toThrow()
  expect(createClient).not.toHaveBeenCalled()
})

it("rejects extra keys, missing write access and failed merge reads", async () => {
  const expanded = { ...policies, unrelated: 0 }
  await expect(updateCommerceSettings(site, expanded)).rejects.toThrow()
  jest.mocked(userCanOnSite).mockResolvedValueOnce(false)
  await expect(updateCommerceSettings(site, policies)).rejects.toThrow("access denied")
  db.single.mockResolvedValueOnce({ data: null, error: { message: "Unavailable" } })
  await expect(updateCommerceSettings(site, policies)).rejects.toThrow("unavailable")
  expect(db.update).not.toHaveBeenCalled()
})