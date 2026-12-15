/** @jest-environment node */
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { renderToStaticMarkup } from "react-dom/server"
import { chromium, webkit } from "playwright"
import postcss from "postcss"
import tailwindcss from "tailwindcss"
import config from "@/tailwind.config"
import { McpAgentSkillSetup } from "@/app/components/skills/mcp-agent-skill-setup"

jest.mock("@/app/hooks/use-auth", () => ({ useAuth: () => ({ user: null }) }))
jest.mock("@/lib/api-keys", () => ({ createApiKey: jest.fn() }))

const agents = ["Grok", "Claude", "OpenAI", "Open Claw", "Hermes", "Muse", "Instinct"]
const markup = renderToStaticMarkup(
  <main className="mx-auto w-full max-w-2xl bg-card p-4 text-foreground">
    <McpAgentSkillSetup expirationDays={1} />
  </main>
).replace(/(?:src|href)="(\/images\/agents\/[\w.-]+\.(svg|png))"/g, (attribute, file, extension) => {
  const asset = readFileSync(join(process.cwd(), "public", file)).toString("base64")
  const mime = extension === "svg" ? "image/svg+xml" : "image/png"
  return attribute.replace(file, `data:${mime};base64,${asset}`)
})

let css: string
const cases = [
  { browser: "Chromium", width: 1024, theme: "dark" },
  { browser: "Chromium", width: 360, theme: "dark" },
  { browser: "Chromium", width: 1024, theme: "light" },
  { browser: "WebKit", width: 1024, theme: "dark safari" },
  { browser: "WebKit", width: 360, theme: "dark safari" },
] as const

beforeAll(async () => {
  const content = cases.map(({ theme }) => ({ raw: `<html class="${theme}">${markup}</html>`, extension: "html" }))
  const styles = ["app/globals.css", "app/safari-fix.css", "app/styles/dark-theme.css"]
    .map(file => readFileSync(join(process.cwd(), file), "utf8")).join("\n")
  css = (await postcss([tailwindcss({ ...config, content })]).process(styles, { from: undefined })).css
}, 20_000)

const webKitCases = cases.filter(({ browser }) => browser === "WebKit")
const chromiumCases = cases.filter(({ browser }) => browser === "Chromium")

async function verifyChips({ browser: browserName, width, theme }: (typeof cases)[number]) {
  const browser = await (browserName === "WebKit" ? webkit : chromium).launch()
  try {
    const page = await browser.newPage({ viewport: { width, height: 400 } })
    await page.setContent(`<!doctype html><html class="${theme}"><head><style>${css}</style></head><body>${markup}</body></html>`)
    expect(await page.getByRole("button", { name: "Use Cursor", exact: true }).count()).toBe(0)
    expect(await page.getByRole("button", { name: "Use Inspect", exact: true }).count()).toBe(0)
    for (const agent of agents) {
      const button = page.getByRole("button", { name: `Use ${agent}`, exact: true })
      const layout = await button.evaluate(element => {
        const chip = element.firstElementChild!
        const label = element.lastElementChild!
        const icon = chip.querySelector("img, svg")!
        const buttonRect = element.getBoundingClientRect()
        const chipRect = chip.getBoundingClientRect()
        const iconRect = icon.getBoundingClientRect()
        const labelRect = label.getBoundingClientRect()
        const chipStyle = getComputedStyle(chip)
        return {
          chipColor: chipStyle.backgroundColor,
          pillColor: getComputedStyle(element).backgroundColor,
          radius: parseFloat(chipStyle.borderTopLeftRadius),
          chipWidth: chipRect.width,
          chipHeight: chipRect.height,
          inset: chipRect.left - buttonRect.left,
          gap: labelRect.left - chipRect.right,
          chipYOffset: (chipRect.top + chipRect.bottom - buttonRect.top - buttonRect.bottom) / 2,
          iconXOffset: (iconRect.left + iconRect.right - chipRect.left - chipRect.right) / 2,
          iconYOffset: (iconRect.top + iconRect.bottom - chipRect.top - chipRect.bottom) / 2,
          iconVisible: iconRect.width > 0 && iconRect.height > 0 && (icon instanceof HTMLImageElement
            ? icon.complete && icon.naturalWidth > 0
            : getComputedStyle(icon).color === "rgb(0, 0, 0)"),
          fitsViewport: buttonRect.right <= document.documentElement.clientWidth,
        }
      })

      expect(layout.chipColor).toBe("rgb(255, 255, 255)")
      if (theme.includes("dark")) expect(layout.pillColor).not.toBe(layout.chipColor)
      expect(layout.chipWidth).toBe(layout.chipHeight)
      expect(layout.radius).toBeGreaterThanOrEqual(layout.chipWidth / 2)
      expect(layout.inset).toBeGreaterThan(0)
      expect(layout.inset).toBeLessThan(layout.chipWidth / 2)
      expect(layout.gap).toBeGreaterThanOrEqual(8)
      expect(layout.chipYOffset).toBeCloseTo(0, 0)
      expect(layout.iconXOffset).toBeCloseTo(0, 0)
      expect(layout.iconYOffset).toBeCloseTo(0, 0)
      expect(layout.iconVisible).toBe(true)
      expect(layout.fitsViewport).toBe(true)
    }
  } finally {
    await browser.close()
  }
}

const chipTest = "keeps agent logos in white circular chips in $browser at $width px ($theme)"
it.each(chromiumCases)(chipTest, verifyChips, 20_000)
const webKitTest = existsSync(webkit.executablePath()) ? it : it.skip
webKitTest.each(webKitCases)(chipTest, verifyChips, 20_000)