/** @jest-environment node */
import { renderToStaticMarkup } from "react-dom/server"
import { chromium } from "playwright"
import postcss from "postcss"
import tailwindcss from "tailwindcss"
import tailwindConfig from "@/tailwind.config"
import type { RecordCategory } from "@/app/records/actions"
import { RecordsSidebar } from "@/app/records/components/RecordsSidebar"

jest.mock("@/app/records/actions", () => ({ resolveRelationsForSidebar: jest.fn() }))
jest.mock("@/app/hooks/use-user-data", () => ({ useUserData: () => ({ userData: {} }) }))
jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: () => "" }) }))

const category = (id: string, parent_category_id: string | null = null): RecordCategory => ({
  id, name: id, site_id: "site", parent_category_id, template_fields: [], icon: null, description: null,
  created_at: "2026-01-01", updated_at: "2026-01-01",
})

it("reveals the category arrow on its own row's hover or keyboard focus, not when hovering a child", async () => {
  const markup = renderToStaticMarkup(<RecordsSidebar categories={[category("Parent"), category("Child", "Parent")]}
    records={[]} isCollapsed={false} selectedCategory="all" selectedRelation={null} onSelectCategory={() => {}} />)
  const { css } = await postcss([tailwindcss({ ...tailwindConfig, content: [{ raw: markup, extension: "html" }] })])
    .process("@tailwind utilities;", { from: undefined })
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ offline: true })
    await page.setContent(markup)
    await page.addStyleTag({ content: css })
    const toggle = page.getByRole("button", { name: "Toggle subcategories for Parent" })
    const arrow = await toggle.elementHandle()
    const waitForOpacity = (opacity: string) => page.waitForFunction(({ arrow, opacity }) =>
      !!arrow && getComputedStyle(arrow).opacity === opacity, { arrow, opacity }, { timeout: 2000 })
    await waitForOpacity("0")
    await page.getByRole("button", { name: "Parent", exact: true }).hover()
    await waitForOpacity("1")
    await page.getByRole("button", { name: "Child", exact: true }).hover()
    await waitForOpacity("0")
    await page.getByRole("button", { name: "Parent", exact: true }).focus()
    await page.keyboard.press("Tab")
    expect(await toggle.evaluate(el => el.matches(":focus-visible"))).toBe(true)
    await waitForOpacity("1")
  } finally {
    await browser.close()
  }
})