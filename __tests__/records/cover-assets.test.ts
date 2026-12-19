import { createAsset, uploadAssetFile, type Asset } from "@/app/assets/actions"
import { isCoverPath, uploadCover } from "@/app/records/lib/cover-assets"

jest.mock("@/app/assets/actions", () => ({ createAsset: jest.fn(), uploadAssetFile: jest.fn() }))
jest.mock("@/lib/supabase/client", () => ({ createClient: jest.fn() }))

const base = "https://workspace.example"
const path = `${base}/storage/v1/object/public/assets/assets/cover.jpeg`
const original = process.env.NEXT_PUBLIC_SUPABASE_URL
beforeEach(() => { process.env.NEXT_PUBLIC_SUPABASE_URL = base; jest.clearAllMocks() })
afterEach(() => {
  if (original === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL
  else process.env.NEXT_PUBLIC_SUPABASE_URL = original
})

it("accepts only image paths from the configured public asset bucket", () => {
  expect(isCoverPath(path)).toBe(true)
  for (const invalid of [path + "?x=1", path.replace(base, "https://other.example"), path.replace("public", "private"),
    path.replace(".jpeg", ".svg"), "data:image/png;base64,AAAA"]) expect(isCoverPath(invalid)).toBe(false)
})

it("registers the uploaded file in the same site's library", async () => {
  const file = new File(["sample"], "Sunset.jpg", { type: "image/jpeg" })
  const asset = { id: "image", name: file.name, file_path: path, site_id: "site" } as Asset
  jest.mocked(uploadAssetFile).mockResolvedValueOnce({ path })
  jest.mocked(createAsset).mockResolvedValueOnce({ asset })
  expect(await uploadCover("site", file)).toEqual(asset)
  expect(createAsset).toHaveBeenCalledWith({ name: file.name, site_id: "site", file_path: path, file_size: file.size, file_type: file.type })
})

it("does not upload unsupported, empty or oversized files", async () => {
  for (const file of [new File(["x"], "movie", { type: "video/mp4" }), new File([], "empty", { type: "image/png" }),
    new File([new Uint8Array(8 * 1024 ** 2 + 1)], "big", { type: "image/png" })]) {
    await expect(uploadCover("site", file)).rejects.toThrow("Invalid cover")
  }
  expect(uploadAssetFile).not.toHaveBeenCalled()
})