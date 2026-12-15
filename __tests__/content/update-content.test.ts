import { revalidatePath } from "next/cache"
import { updateContent } from "@/app/content/actions"
import { createClient, createServiceClient } from "@/lib/supabase/server"

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }))
jest.mock("@/lib/supabase/server", () => ({ createClient: jest.fn(), createServiceClient: jest.fn() }))
jest.mock("@/app/content/delete-content", () => ({ deleteContentRecord: jest.fn() }))

const contentId = "11111111-1111-4111-8111-111111111111"
const siteId = "22222222-2222-4222-8222-222222222222"
const input = { contentId, title: "Edited content", type: "video" } as const

function setup(canUpdate = true, fields = {}) {
  const single = jest.fn().mockResolvedValue({ data: { id: contentId, type: "video" }, error: null })
  const write = { eq: jest.fn().mockReturnThis(), is: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), single }
  const update = jest.fn().mockReturnValue(write)
  const maybeSingle = jest.fn().mockResolvedValue({ data: { site_id: siteId, ...fields }, error: null })
  const rpc = jest.fn(async (name: string) => ({ data: name === "user_can" && canUpdate, error: null }))
  jest.mocked(createClient).mockResolvedValue({
    auth: { getUser: jest.fn().mockResolvedValue({ data: { user: { id: "editor" } }, error: null }) },
    from: jest.fn().mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle }) }), update }),
    rpc,
  })
  return { rpc, update, write }
}

beforeEach(() => jest.clearAllMocks())

it("persists the selected type in the workspace of the authenticated editor", async () => {
  const { rpc, update, write } = setup()
  await expect(updateContent(input)).resolves.toMatchObject({ content: { type: "video" } })
  expect(rpc).toHaveBeenCalledWith("user_can", { p_site_id: siteId, p_command: "update" })
  expect(update).toHaveBeenCalledWith(expect.objectContaining({ type: "video" }))
  expect(write.eq.mock.calls).toEqual([["id", contentId], ["site_id", siteId]])
  expect(revalidatePath).toHaveBeenCalledWith("/content")
  expect(createServiceClient).not.toHaveBeenCalled()
})

it("rejects invalid types and refuses writes without workspace update permission", async () => {
  const { update } = setup(false)
  await expect(updateContent({ ...input, type: "constructor" as never })).resolves.toEqual({ error: "Invalid content type" })
  expect(createClient).not.toHaveBeenCalled()
  await expect(updateContent(input)).resolves.toEqual({ error: "You do not have permission to edit this content" })
  expect(update).not.toHaveBeenCalled()
})

it("does not overwrite the type when saving a rating", async () => {
  const { update } = setup()
  await updateContent({ contentId, title: input.title, performance_rating: 4, skipRevalidation: true })
  expect(update.mock.calls[0][0]).not.toHaveProperty("type")
})

it("preserves the stored history when the user edits or clears instructions", async () => {
  const suffix = "\n\n## AI revision history (managed)\n\n### Original version\n    Original copy"
  const updated_at = "2026-12-02T12:00:00Z"
  const { update, write } = setup(true, { instructions: `Old notes${suffix}`, updated_at, command_id: null })
  await updateContent({ ...input, instructions: "", expectedUpdatedAt: updated_at })
  expect(update).toHaveBeenCalledWith(expect.objectContaining({ instructions: suffix }))
  expect(write.eq).toHaveBeenCalledWith("updated_at", updated_at)
  expect(write.is).toHaveBeenCalledWith("command_id", null)
})

it("does not save a stale form over a newer revision", async () => {
  const { update } = setup(true, { updated_at: "2026-12-02T12:00:00Z" })
  await expect(updateContent({ ...input, expectedUpdatedAt: null })).resolves.toEqual({
    error: "This content has changed. Reload before saving again.",
  })
  expect(update).not.toHaveBeenCalled()
})