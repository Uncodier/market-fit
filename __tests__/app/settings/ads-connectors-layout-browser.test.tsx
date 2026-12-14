/** @jest-environment node */
import { readFileSync } from "node:fs"
import { renderToStaticMarkup } from "react-dom/server"
import { chromium, webkit } from "playwright"
import postcss from "postcss"
import tailwindcss from "tailwindcss"
import { AdsPlatformCard } from "@/app/settings/ads-platform-card"
import { ADS_PLATFORMS } from "@/app/settings/ads-settings-config"
import { SettingsContentLayout } from "@/app/settings/settings-content-layout"
import tailwindConfig from "@/tailwind.config"
import { connector, translate } from "../connectors/fixtures"

jest.mock("@/app/context/LocalizationContext", () => ({ useLocalization: () => ({ t: translate }) }))
jest.unmock("next/image")

const markup = renderToStaticMarkup(<SettingsContentLayout>
  <AdsPlatformCard platform={ADS_PLATFORMS[0]} siteId="workspace" canManage onConnect={() => {}}
    accounts={[{ ...connector, toolkit_slug: "metaads", provider_status: "REVOKED", revocation_pending: true,
      display_name: `Acme-${"West".repeat(32)}` }]} />
  <AdsPlatformCard platform={ADS_PLATFORMS[4]} siteId="workspace" canManage accounts={[]} onConnect={() => {}} />
</SettingsContentLayout>)

it.each([
  { name: "mobile WebKit", engine: webkit, width: 320, htmlClass: "safari dark" },
  { name: "desktop Chromium", engine: chromium, width: 1280, htmlClass: "" },
])("keeps platform names, account status and actions inside the settings cards in $name", async ({ engine, width, htmlClass }) => {
  const read = (path: string) => readFileSync(new URL(path, `file://${process.cwd()}/`), "utf8")
  const { css } = await postcss([tailwindcss({
    ...tailwindConfig,
    content: [{ raw: markup, extension: "html" }],
  })]).process(read("app/globals.css"), { from: undefined })
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({ viewport: { width, height: 720 }, offline: true })
    await page.setContent(`<!doctype html><html lang="en" class="${htmlClass}"><body>${markup}</body></html>`)
    await page.addStyleTag({ content: `${css}\n${read("app/safari-fix.css")}\n${read("app/styles/mobile-primary-buttons.css")}` })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    for (const name of ["Meta Ads", "Microsoft Advertising"]) {
      const card = page.getByRole("region", { name, exact: true })
      const result = await card.evaluate(element => {
        const frame = element.getBoundingClientRect()
        const action = element.querySelector("button")!.getBoundingClientRect()
        const heading = element.querySelector("h3")!.getBoundingClientRect()
        const logo = element.querySelector("[aria-hidden='true']")!.getBoundingClientRect()
        return {
          fits: element.scrollWidth <= element.clientWidth && action.right <= frame.right && heading.right <= frame.right,
          logoBeforeTitle: logo.right <= heading.left,
          height: action.height,
        }
      })
      expect(result.fits).toBe(true)
      expect(result.logoBeforeTitle).toBe(true)
      expect(result.height).toBeGreaterThanOrEqual(width === 320 ? 44 : 32)
    }
    expect(await page.getByText("Disconnect pending · remote revocation unconfirmed").isVisible()).toBe(true)
  } finally { await browser.close() }
}, 20_000)