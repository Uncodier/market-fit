import { canBrandLauncher, launcherBounds, launcherInk, packLauncherMask, readLauncherMask, savedLauncherMask } from "@/app/components/settings/launcher-mask"
import type { Site } from "@/app/context/site-types"

const site = (plan: string) => ({ billing: { plan } } as Site)

test("accepts transparent diagonals touching all corners and trims padded marks", () => {
  const alpha = (values: number[]) => new Uint8ClampedArray(values.flatMap(a => [0, 0, 0, a]))
  expect(launcherBounds(alpha([255,0,255, 0,255,0, 255,0,255]), 3, 3))
    .toEqual({ left: 0, top: 0, width: 3, height: 3 })
  expect(launcherBounds(alpha([0,0,0,0, 0,255,255,0, 0,0,0,0]), 4, 3))
    .toEqual({ left: 1, top: 1, width: 2, height: 1 })
  expect(() => launcherBounds(alpha([255,255,255,255]), 4, 1)).toThrow("transparent")
  expect(() => launcherBounds(alpha([0,20]), 2, 1)).toThrow("opacity")
})

test("only eligible plans can replace or remove a saved mask", () => {
  for (const plan of ["engine", "foundry", "enterprise", "reactor", "starter", "startup"]) {
    expect(canBrandLauncher(site(plan))).toBe(true)
  }
  for (const plan of ["commission", "free", "credits", "unknown"]) {
    expect(canBrandLauncher(site(plan))).toBe(false)
  }
  const pixels = new Uint8ClampedArray(64 * 64 * 4)
  expect(() => packLauncherMask(pixels)).toThrow()
  pixels[3] = 255
  pixels[7] = 136
  const value = packLauncherMask(pixels)
  expect(value).toHaveLength(2735)
  expect(atob(value.slice(3)).charCodeAt(0)).toBe(0xf8)
  expect(savedLauncherMask(site("commission"), value)).toBe("")
  expect(savedLauncherMask(site("engine"), value)).toBe(value)
  expect(() => savedLauncherMask(site("engine"), "<svg/>")).toThrow()
  const existing = { ...site("engine"), settings: { channels: { website: { chat_launcher_mask: value } } } } as Site
  expect(savedLauncherMask(existing, undefined)).toBe(value)
  expect(savedLauncherMask(existing, "")).toBe("")
  expect(launcherInk("#e0ff17")).toBe(0)
  expect(launcherInk("#2f66c9")).toBe(255)
})

test("rejects unsupported types and oversized files before decoding", async () => {
  await expect(readLauncherMask(new File(["hello"], "icon.jpg", { type: "image/jpeg" }))).rejects.toThrow("PNG")
  await expect(readLauncherMask(new File([new Uint8Array(524289)], "icon.png", { type: "image/png" }))).rejects.toThrow("512")
})