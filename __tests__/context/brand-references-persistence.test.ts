/** @jest-environment node */
import { adaptSiteToForm } from "@/app/components/settings/data-adapter"
import { persistSiteSettings } from "@/app/context/site-update-settings"
import type { Site, SiteSettings } from "@/app/context/site-types"
import { brandReferenceUrl, readBrandReferences } from "@/lib/branding/visual-references"

jest.mock("@/app/agents/voice-sync", () => ({ requestVoiceAgentResync: jest.fn() }))

const siteId = "00000000-0000-4000-8000-000000000001"
const file = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}.webp`
const refs = { logo: file(1), icon: file(2), artwork: [3, 4, 5, 6].map(file) }

function fixture() {
  let branding: SiteSettings["branding"] = { brand_essence: "Original", logo_variations: [{ name: "Legacy" }] }
  const site = () => ({ id: siteId, settings: { branding } }) as Site
  const write = { eq: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), single: jest.fn().mockResolvedValue({ data: { id: "row", site_id: siteId } }) }
  const query = {
    eq: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(),
    single: jest.fn(async () => ({ data: { branding, updated_at: "snapshot" } })),
    update: jest.fn((patch: SiteSettings) => { branding = patch.branding; return write }),
  }
  const save = (patch: SiteSettings["branding"]) => persistSiteSettings({
    siteId, currentSite: site(), settings: { branding: patch }, supabase: { from: () => query },
    setCurrentSite: jest.fn(), setSites: jest.fn(), loadSites: jest.fn(), setError: jest.fn(),
    shouldPreventRefresh: () => true, isOnProtectedPage: () => false,
  })
  return { site, save, query, write }
}

it("round-trips all six references independently of text branding edits, including removal", async () => {
  const { site, save, write } = fixture()
  // This text form predates the visual edit and must not submit stale references.
  const textForm = adaptSiteToForm(site()).branding
  expect(textForm).not.toHaveProperty("visual_references")
  await save({ visual_references: refs })
  expect(write.eq).toHaveBeenCalledWith("updated_at", "snapshot")
  expect(site().settings?.branding).toMatchObject({ brand_essence: "Original", visual_references: refs })
  await save({ ...textForm, brand_essence: "Updated" })
  expect(readBrandReferences(site().settings?.branding?.visual_references)).toEqual(refs)
  await save({ visual_references: {} })
  expect(site().settings?.branding).toMatchObject({ brand_essence: "Updated", logo_variations: [{ name: "Legacy" }], visual_references: {} })
})

it("limits reads of malformed legacy values and rejects over-cap or unsafe writes", async () => {
  jest.spyOn(console, "error").mockImplementation(() => {})
  try {
    const { save, query } = fixture()
    expect(readBrandReferences({ icon: "data:image/png;base64,large", logo: "https://other.example.test/logo", artwork: Array(8).fill(file(2)) })).toEqual({ artwork: Array(4).fill(file(2)) })
    await expect(save({ visual_references: { artwork: Array(5).fill(file(2)) } })).rejects.toThrow()
    await expect(save({ visual_references: { logo: `../other/${file(1)}` } })).rejects.toThrow()
    expect(query.update).not.toHaveBeenCalled()
  } finally { jest.restoreAllMocks() }
})

it("builds previews under the selected project only, without accepting external URLs or path traversal", () => {
  const old = process.env.NEXT_PUBLIC_SUPABASE_URL
  try {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://storage.example.test"
    expect(brandReferenceUrl(siteId, file(1))).toBe(`https://storage.example.test/storage/v1/object/public/assets/brand-references/${siteId}/${file(1)}`)
    for (const value of [`../${file(1)}`, "https://example.test", `${file(1)}?token=value`, `${file(1)}\n`]) {
      expect(brandReferenceUrl(siteId, value)).toBeUndefined()
    }
  } finally {
    if (old === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL
    else process.env.NEXT_PUBLIC_SUPABASE_URL = old
  }
})