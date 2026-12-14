import { catalogIconUrl } from "@/__tests__/fixtures/module-icon-url"
import {
  getModuleImagePrompt,
  getModuleImageUrl,
  MODULE_IMAGE_HINTS,
} from "@/app/config/module-image-visuals"
import type { WorkspaceArea } from "@/app/config/navigation-areas"

const PROCUREMENT_MODULES: [WorkspaceArea, string, string][] = [
  ["buying", "suppliers", "supplier building"],
  ["buying", "purchaseRequests", "request clipboard"],
  ["buying", "procurementApprovals", "approval stamp"],
  ["buying", "procurementTenders", "sealed envelope"],
  ["buying", "procurementRules", "rule book"],
  ["buying", "purchasesLibrary", "single blown-glass musical note"],
  ["settings", "procurementSettings", "procurement gear"],
]

describe("procurement module images", () => {
  it.each(PROCUREMENT_MODULES)(
    "uses a stable 3D object for %s/%s",
    (area, itemKey, subject) => {
      const prompt = getModuleImagePrompt(area, itemKey, "Original title")

      expect(MODULE_IMAGE_HINTS[itemKey]).toBe(subject)
      const refreshed = !["suppliers", "purchaseRequests"].includes(itemKey)
      expect(prompt).toContain(refreshed ? `Volumetric 3D isometric object of a ${subject}` : `Front-facing 3D ${subject}`)
      expect(prompt).toContain("Show one")
      expect(prompt).toContain(refreshed ? "physically based materials (PBR)" : "smooth glossy plastic and frosted glass texture")
      expect(prompt).toContain("strong legibility at small UI sizes")
      expect(prompt).toMatch(/; no .*objects/)
      expect(prompt).not.toContain("Original title")
      expect(getModuleImagePrompt(area, itemKey, "Translated title")).toBe(prompt)
      expect(getModuleImagePrompt(area, itemKey, "")).toBe(prompt)

      const url = getModuleImageUrl(area, itemKey, "Original title")
      expect(url).toEqual(catalogIconUrl(itemKey))
      expect(getModuleImageUrl(area, itemKey, "Translated title")).toBe(url)
    },
  )

  it("keeps each procurement module image distinct", () => {
    const urls = PROCUREMENT_MODULES.map(([area, itemKey]) =>
      getModuleImageUrl(area, itemKey, "Ignored title"),
    )

    expect(new Set(urls).size).toBe(PROCUREMENT_MODULES.length)
  })
})