import { createClient } from "@/lib/supabase/server"
import { addRecordCategoryComment, getRecordCategoryComments } from "@/app/records/category-presentation-actions"
import { updateRecordCategory } from "@/app/records/actions"
import { CATEGORY_COMMENT_LIMIT, CATEGORY_COMMENT_PAGE_SIZE, RECORD_CATEGORY_COVER_PRESETS } from "@/app/records/lib/category-presentation"

jest.mock("@/lib/supabase/server", () => ({ createClient: jest.fn() }))
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }))
jest.mock("next/server", () => ({ after: jest.fn() }))
jest.mock("@/app/records/lib/record-embedding-worker", () => ({ processRecordEmbeddingsById: jest.fn() }))

const id = "00000000-0000-4000-8000-0000000000ab"
const version = "2026-12-17T07:38:12.442098+00:00"
const comment = { id: "00000000-0000-4000-8000-000000000001", is_mine: true, body: "A note", created_at: version }
const rpc = jest.fn(), single = jest.fn(), getUser = jest.fn(), from = jest.fn()
const client = { auth: { getUser }, rpc, from }
beforeEach(() => {
  jest.resetAllMocks()
  jest.mocked(createClient).mockResolvedValue(client)
  getUser.mockResolvedValue({ data: { user: { id: "user" } } })
  jest.spyOn(console, "error").mockImplementation(() => undefined)
})
afterEach(() => jest.restoreAllMocks())

it.each(["signed out", "rejected session", "anonymous", "demo"])("blocks comment reads, posts and appearance writes while %s", async reason => {
  if (reason === "demo") jest.mocked(createClient).mockResolvedValue({ ...client, _isDemo: true })
  if (reason === "anonymous") getUser.mockResolvedValue({ data: { user: { is_anonymous: true } } })
  if (reason === "signed out") getUser.mockResolvedValue({ data: { user: null } })
  if (reason === "rejected session") getUser.mockResolvedValue({ data: { user: { id } }, error: { message: "Expired" } })
  expect(await getRecordCategoryComments(id)).toHaveProperty("error")
  expect(await addRecordCategoryComment(id, "comment")).toHaveProperty("error")
  expect(await updateRecordCategory(id, { cover_preset: null }, version)).toHaveProperty("error")
  expect(rpc).not.toHaveBeenCalled(); expect(from).not.toHaveBeenCalled()
})

it("sends only the category ID and trimmed text; serializes only the comment DTO returned by the real write", async () => {
  const stored = { ...comment, author_id: id, email: "unused@example.invalid", display_name: "Unused name" }
  rpc.mockReturnValue({ single }); single.mockResolvedValue({ data: stored })
  expect(await addRecordCategoryComment(id.toUpperCase(), `  ${comment.body}\n`)).toEqual({ comment })
  expect(rpc.mock.calls).toEqual([["add_record_category_comment_v1", { p_category_id: id, p_body: comment.body }]])
  expect(single).toHaveBeenCalledTimes(1); expect(from).not.toHaveBeenCalled()
  rpc.mockResolvedValue({ data: [stored, { ...stored, is_mine: false }] })
  expect(await getRecordCategoryComments(id)).toEqual({ comments: [comment, { ...comment, is_mine: false }] })
  expect(rpc).toHaveBeenLastCalledWith("list_record_category_comments_v1", { p_category_id: id })
})

it("validates category and bounded body before asking for a session", async () => {
  for (const invalid of ["", "   \n", "X".repeat(CATEGORY_COMMENT_LIMIT + 1), { body: "hi", author_id: id }]) {
    expect(await addRecordCategoryComment(id, invalid as string)).toHaveProperty("error")
  }
  expect(await getRecordCategoryComments("demo-site")).toHaveProperty("error")
  expect(await addRecordCategoryComment("x", "A note")).toHaveProperty("error")
  expect(createClient).not.toHaveBeenCalled()
})

it("distinguishes an empty page from hidden categories, rollout failure, and invalid or excessive results", async () => {
  rpc.mockResolvedValue({ data: [] })
  expect(await getRecordCategoryComments(id)).toEqual({ comments: [] })
  for (const response of [{ data: null }, { data: [{}] }, { data: Array(CATEGORY_COMMENT_PAGE_SIZE + 1).fill(comment) },
    { data: [], error: { code: "42501", message: "private diagnostics" } }, { error: { code: "PGRST202" } }]) {
    rpc.mockResolvedValue(response)
    const result = await getRecordCategoryComments(id)
    expect(result.comments).toBeUndefined(); expect(result.error).toBeTruthy(); expect(result.error).not.toMatch(/private diagnostics/)
  }
})

it.each([null, { ...comment, body: "Other body" }, { ...comment, is_mine: false }, "transport", "database"])(
  "never confirms or replays a post after an invalid receipt or an ambiguous write: %p", async response => {
    rpc.mockReturnValue({ single })
    if (response === "transport") single.mockRejectedValue(new Error("private diagnostics"))
    else if (response === "database") single.mockResolvedValue({ error: { code: "XX000", message: "private diagnostics" } })
    else single.mockResolvedValue({ data: response })
    expect(await addRecordCategoryComment(id, comment.body)).toEqual({ error: expect.stringMatching(/reopen comments/i) })
    expect(rpc).toHaveBeenCalledTimes(1); expect(single).toHaveBeenCalledTimes(1)
  },
)

it.each([...RECORD_CATEGORY_COVER_PRESETS, null])("saves only cover_preset=%s with the original optimistic version", async cover_preset => {
  const data = { id, cover_preset, updated_at: version }
  const query = { update: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(),
    maybeSingle: jest.fn().mockResolvedValue({ data }) }
  from.mockReturnValue(query)
  expect(await updateRecordCategory(id, { cover_preset }, version)).toEqual({ category: data })
  expect(from.mock.calls).toEqual([["record_categories"]]); expect(query.update.mock.calls).toEqual([[{ cover_preset }]])
  expect(query.eq.mock.calls).toEqual([["id", id], ["updated_at", version]])
  query.maybeSingle.mockResolvedValue({ data: null })
  expect(await updateRecordCategory(id, { cover_preset }, version)).toHaveProperty("conflict", true)
  query.maybeSingle.mockResolvedValue({ error: { code: "PGRST204", message: "private schema diagnostics" } })
  expect((await updateRecordCategory(id, { cover_preset }, version)).error).toMatch(/unable to save/i)
})

it("updates the asset and crop together and rejects invalid combinations", async () => {
  const cover = { cover_preset: null, cover_asset_id: id, cover_position: 42 }
  for (const update of [{ cover_asset_id: id }, { ...cover, cover_position: 101 }, { ...cover, cover_preset: "mist" as const },
    { ...cover, cover_asset_id: "https://example.invalid" }]) {
    expect(await updateRecordCategory(id, update, version)).toHaveProperty("error")
  }
  expect(createClient).not.toHaveBeenCalled()
  const query = { update: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(),
    maybeSingle: jest.fn().mockResolvedValue({ data: cover }) }
  from.mockReturnValue(query)
  expect(await updateRecordCategory(id, cover, version)).toEqual({ category: cover })
  expect(query.update).toHaveBeenCalledWith(cover)
  expect(query.eq).toHaveBeenCalledWith("updated_at", version)
})

it("refuses arbitrary styles, URLs and unknown fields rather than passing them to storage", async () => {
  for (const updates of [{ cover_preset: "red" }, { cover_preset: "https://example.invalid" }, { cover_preset: "mist", site_id: id }]) {
    expect(await updateRecordCategory(id, updates as never, version)).toHaveProperty("error")
  }
  expect(createClient).not.toHaveBeenCalled()
})