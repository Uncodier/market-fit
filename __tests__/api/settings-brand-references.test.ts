/** @jest-environment node */
import sharp from "sharp"
import { POST } from "@/app/api/settings/brand-references/route"
import { requireSiteAccess } from "@/lib/auth/api-site-access"
import { MAX_BRAND_FILE_BYTES } from "@/lib/branding/visual-references"
import { uploadBrandReference } from "@/app/components/settings/brand-visual-references"

jest.mock("@/lib/auth/api-site-access", () => ({ requireSiteAccess: jest.fn() }))

const site = "00000000-0000-4000-8000-000000000001"
const upload = jest.fn()
const from = jest.fn(() => ({ upload }))
const rpc = jest.fn()
function request(body = new Uint8Array([1]), extra = {}) {
  return new Request("https://app.example.test/api/settings/brand-references", {
    method: "POST", body, headers: {
      host: "app.example.test", origin: "https://app.example.test", "content-type": "image/png", "x-site-id": site, ...extra,
    },
  })
}
beforeEach(() => {
  jest.clearAllMocks()
  rpc.mockResolvedValue({ data: true, error: null })
  upload.mockResolvedValue({ error: null })
  jest.mocked(requireSiteAccess).mockResolvedValue({
    role: "collaborator", userId: "actor", userEmail: null,
    supabase: { rpc, storage: { from } } as unknown as NonNullable<Awaited<ReturnType<typeof requireSiteAccess>>["supabase"]>,
  })
})

it("stores a bounded WebP at a new scoped key, never the original bytes or filename", async () => {
  const png = await sharp({ create: { width: 1800, height: 360, channels: 4, background: "transparent" } }).png().toBuffer()
  const response = await POST(request(new Uint8Array(png)))
  expect(response.status).toBe(201)
  const { filename } = await response.json()
  expect(filename).toMatch(/^[a-f0-9-]{36}\.webp$/)
  expect(requireSiteAccess).toHaveBeenCalledWith(expect.any(Request), site)
  expect(rpc).toHaveBeenCalledWith("user_can", { p_site_id: site, p_command: "update" })
  expect(from).toHaveBeenCalledWith("assets")
  expect(upload).toHaveBeenCalledWith(`brand-references/${site}/${filename}`, expect.any(Buffer), { contentType: "image/webp", upsert: false })
  expect(await sharp(upload.mock.calls[0][1]).metadata()).toMatchObject({ format: "webp", width: 1600, height: 320, hasAlpha: true })
})

it.each([401, 403])("does not upload when authentication/site membership is denied (%i)", async status => {
  jest.mocked(requireSiteAccess).mockResolvedValueOnce({ error: Response.json({}, { status }) as never })
  expect((await POST(request())).status).toBe(status)
  expect(rpc).not.toHaveBeenCalled()
  expect(upload).not.toHaveBeenCalled()
})

it("sends a selected file through the actual client and route, returning only its generated filename", async () => {
  jest.mocked(fetch).mockImplementationOnce((url, init) => {
    const headers = new Headers(init?.headers)
    headers.set("host", "app.example.test")
    headers.set("origin", "https://app.example.test")
    return POST(new Request(`https://app.example.test${url}`, { ...init, headers }))
  })
  const png = await sharp({ create: { width: 16, height: 16, channels: 4, background: "red" } }).png().toBuffer()
  const file = new File([new Uint8Array(png)], "logo.png", { type: "image/png" })
  const name = await uploadBrandReference(site, file, "logo")
  expect(upload.mock.calls[0][0]).toBe(`brand-references/${site}/${name}`)
})

it("does not upload for a read-only user or accept a demo project or foreign origin", async () => {
  rpc.mockResolvedValueOnce({ data: false, error: null })
  expect((await POST(request())).status).toBe(403)
  expect((await POST(request(undefined, { "x-site-id": "demo-site" }))).status).toBe(400)
  expect((await POST(request(undefined, { origin: "https://other.example.test" }))).status).toBe(403)
  expect(requireSiteAccess).toHaveBeenCalledTimes(1)
  expect(upload).not.toHaveBeenCalled()
})

it("rejects incorrect signatures, unreadable images, and oversized bodies even without Content-Length", async () => {
  expect((await POST(request(undefined, { "content-type": "image/svg+xml" }))).status).toBe(415)
  expect((await POST(request(new TextEncoder().encode("<svg/>")))).status).toBe(415)
  expect((await POST(request(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])))).status).toBe(422)
  expect((await POST(request(new Uint8Array(MAX_BRAND_FILE_BYTES + 1)))).status).toBe(413)
  expect(upload).not.toHaveBeenCalled()
})