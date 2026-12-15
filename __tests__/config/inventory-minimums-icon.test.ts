import { catalogIconUrl } from "@/__tests__/fixtures/module-icon-url"
import { NAV_ITEM_ICON } from "@/app/config/module-visuals"
import { Boxes, EmptyShelf } from "@/app/components/ui/icons"
import { getModuleImagePrompt, getModuleImageUrl } from "@/app/config/module-image-visuals"

describe("inventory minimums icon", () => {
  it("uses an empty shelf instead of inventory boxes", () => {
    expect(NAV_ITEM_ICON.inventory).toBe(Boxes)
    expect(NAV_ITEM_ICON.inventoryMinimums).toBe(EmptyShelf)
    expect(NAV_ITEM_ICON.inventoryMinimums).not.toBe(NAV_ITEM_ICON.inventory)
  })

  it("uses its own catalog icon regardless of the translated title", () => {
    const expected = getModuleImageUrl("operations", "inventoryMinimums", "Inventory minimums")
    expect(expected).toEqual(catalogIconUrl("inventoryMinimums"))
    expect(getModuleImageUrl("operations", "inventoryMinimums", "Minimum stock")).toBe(expected)
    expect(expected).not.toBe(getModuleImageUrl("operations", "inventory", "Inventory"))
  })

  it("defines a distinct subject for image generation", () => {
    expect(getModuleImagePrompt("operations", "inventoryMinimums", "Inventory minimums"))
      .toContain("Front-facing 3D empty retail shelf")
  })
})