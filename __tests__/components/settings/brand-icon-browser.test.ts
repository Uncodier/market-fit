/** @jest-environment node */
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { chromium } from "playwright"
import sharp from "sharp"
import { rasterizeBrandIcon } from "@/app/components/settings/rasterize-brand-icon"

it("converts a real ICO into readable, transparent raster pixels without contacting storage", async () => {
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage({ offline: true })
    const bytes = Array.from(readFileSync(resolve(__dirname, "../../../public/favicon.ico")))
    const file = await page.evaluateHandle(raw => new File([new Uint8Array(raw)], "icon.ico", { type: "image/x-icon" }), bytes)
    const png = await page.evaluateHandle(rasterizeBrandIcon, file)
    const output = await png.evaluate(async blob => ({ type: blob.type, bytes: Array.from(new Uint8Array(await blob.arrayBuffer())) }))
    expect(output.type).toBe("image/png")
    const metadata = await sharp(Buffer.from(output.bytes)).metadata()
    expect(metadata.format).toBe("png")
    expect(metadata.width).toBeGreaterThan(0)
    expect(metadata.width).toBeLessThanOrEqual(256)
    expect(metadata.hasAlpha).toBe(true)
  } finally { await browser.close() }
}, 15000)