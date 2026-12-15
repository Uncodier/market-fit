import { getAssets } from "@/app/assets/actions"
import { createClient } from "@/lib/supabase/client"

jest.mock("@/lib/supabase/client", () => ({ createClient: jest.fn() }))

it("scopes the library read by site and excludes only explicitly linked Canvas backing rows", async () => {
  const original = { id: "original", name: "Cover.png", site_id: "site-a", is_public: true, canvas_import_source_id: null }
  const legacy = { ...original, id: "legacy", is_public: false }
  const upload = { ...legacy, id: "upload" }
  let rows = [original, legacy, upload, { ...upload, id: "other-original", site_id: "site-b" },
    { ...upload, id: "backing", canvas_import_source_id: original.id }]
  type Row = (typeof rows)[number]
  const query = {
    select: jest.fn().mockReturnThis(),
    eq: jest.fn(function(this: unknown, column: keyof Row, value: string) { rows = rows.filter(row => row[column] === value); return this }),
    is: jest.fn(function(this: unknown, column: keyof Row, value: null) { rows = rows.filter(row => row[column] === value); return this }),
    order: jest.fn(() => Promise.resolve({ data: rows, error: null })),
  }
  const from = jest.fn(() => query)
  jest.mocked(createClient).mockReturnValue({ from })
  expect(await getAssets("site-a")).toEqual({ assets: [original, legacy, upload] })
  expect(from).toHaveBeenCalledWith("assets")
  expect(query.eq).toHaveBeenCalledWith("site_id", "site-a")
  expect(query.is).toHaveBeenCalledWith("canvas_import_source_id", null)
  expect(query.order).toHaveBeenCalledWith("created_at", { ascending: false })
})