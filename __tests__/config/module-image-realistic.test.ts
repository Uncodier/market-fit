import { getModuleImagePrompt } from "@/app/config/module-image-visuals"
import { getRealisticModuleImagePrompt } from "@/app/config/module-image-realistic"

describe("selected realistic navigation refresh", () => {
  it.each([
    ["attendance", "turquoise enamel", "pastel peach"],
    ["employee", "cobalt enamel", "pastel peach"],
    ["personalClock", "cobalt blue", "pastel butter-yellow"],
    ["attendanceOpenShifts", "vibrant teal", "pastel lavender"],
    ["attendanceCorrections", "amber orange", "pastel mint"],
    ["organizationChart", "deep navy", "warm ivory"],
    ["recruitment", "cobalt glass", "pastel peach"],
    ["hrJobs", "amber glass", "pastel mint"],
    ["hrApplications", "teal glass", "pastel lavender"],
    ["hrCandidates", "violet glass", "pastel butter-yellow"],
    ["hrInterviews", "coral glass", "pastel sky-blue"],
    ["hrOffers", "royal blue glass", "pastel rose"],
    ["contracts", "deep plum lacquer", "pastel lavender"],
    ["payroll", "emerald green", "pastel rose"],
    ["humanResources", "coral red", "pastel sky-blue"],
    ["attendanceSettings", "turquoise enamel", "pastel peach"],
    ["inventoryMovements", "teal enamel", "pastel lavender"],
    ["inventoryTransfers", "cobalt blue powder-coated steel", "pastel butter-yellow"],
    ["procurementSettings", "golden orange", "pastel lavender"],
    ["appsLauncher", "cobalt blue", "pastel peach"],
    ["procurementApprovals", "emerald green", "pastel rose"],
    ["procurementRules", "royal purple", "pastel butter-yellow"],
    ["procurementTenders", "warm red", "pastel mint"],
    ["profile", "turquoise", "pastel coral"],
    ["notifications", "golden yellow", "pastel sky-blue"],
    ["businessOpen", "emerald green", "pastel peach"],
    ["businessClosed", "warm red", "pastel peach"],
    ["themeLight", "golden yellow", "pastel sky-blue"],
    ["themeDark", "violet", "pastel lavender-blue"],
    ["theme", "violet", "pastel sky-blue"],
    ["adsConnectors", "coral-red enamel", "pastel lavender"],
    ["copywriting", "royal violet", "pastel peach"],
  ])("combines realistic rendering with UI clarity for %s", (key, color, background) => {
    const prompt = getModuleImagePrompt("buying", key, "Ignored title")
    expect(prompt).toContain(key === "appsLauncher" ? "Front-facing 3D App Store symbol" : "Volumetric 3D isometric")
    expect(prompt).toContain("Show one")
    expect(prompt).toContain("completely textless")
    expect(prompt).toContain("physically based materials (PBR)")
    expect(prompt).toContain("ZERO contact shadows")
    expect(prompt).toContain("no cast shadow on the background")
    expect(prompt).toContain("88 to 92 percent")
    expect(prompt).toContain("strong legibility at small UI sizes")
    expect(prompt).toContain(color)
    expect(prompt).toContain(background)
    expect(prompt).toContain("Unreal Engine 5")
    expect(prompt.length).toBeLessThanOrEqual(2000)
    if (key === "organizationChart") {
      expect(prompt).toContain("three coworkers shoulder to shoulder sculpted from translucent polished glass")
      expect(prompt).toContain("refraction where silhouettes overlap")
    }
    if (key === "copywriting") {
      expect(prompt).toContain("Show one fountain pen nib")
      expect(prompt).toContain("no paper, pen body, ink, stars, or extra objects")
    }
    if (key === "adsConnectors") expect(prompt).toContain("Show one chunky handheld advertising megaphone")
    if (key === "appsLauncher") {
      expect(prompt).toContain("Strict frontal orthographic view")
      expect(prompt).toContain("no isometric angle")
      expect(prompt).toContain("not visible side faces")
      expect(prompt).not.toContain("gentle three-quarter isometric perspective")
      expect(prompt).toContain("exactly three thick rounded bars")
      expect(prompt).toContain("no grid, squares")
      expect(prompt).not.toContain("two-by-two")
    } else {
      expect(prompt).not.toContain("Front-facing")
      expect(prompt).not.toContain("no isometric angle")
    }
    expect(getModuleImagePrompt("settings", key, "Translated title")).toBe(prompt)
  })

  it.each([
    ["inventoryMovements", "rotary stock-card file", "broad fan of upright ivory cards", "No books, bindings, calendars"],
    ["inventoryTransfers", "loaded hand truck", "single taped cardboard carton", "no arrows, delivery van"],
  ])("gives %s a distinct physical silhouette instead of arrows", (key, subject, detail, exclusions) => {
    const prompt = getModuleImagePrompt("operations", key, "Ignored title")
    expect(prompt).toContain(`3D isometric object of a ${subject}`)
    expect(prompt).toContain(detail)
    expect(prompt).toContain(exclusions)
  })

  it.each(["settingsGeneral", "purchasesOrders", "purchaseRequests", "suppliers", "campaigns"])(
    "preserves unrelated prompts for %s", (key) => {
      expect(getRealisticModuleImagePrompt(key, "object")).toBeUndefined()
      expect(getModuleImagePrompt("buying", key, "")).toContain("Front-facing 3D")
    },
  )
})