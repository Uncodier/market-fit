import { z } from "zod"

export const brandColorKeys = [
  "primary_color", "secondary_color", "accent_color", "success_color",
  "warning_color", "error_color", "background_color", "surface_color",
] as const
export const brandFontKeys = ["primary_font", "secondary_font"] as const

export type BrandColorKey = typeof brandColorKeys[number]
export type BrandFontKey = typeof brandFontKeys[number]
export type BrandStyleKey = BrandColorKey | BrandFontKey

const usageSchema = z.object({ dos: z.array(z.string()), donts: z.array(z.string()) })
export const brandUsageSchema = z.record(z.enum([...brandColorKeys, ...brandFontKeys]), usageSchema)
export type BrandUsageExamples = z.infer<typeof brandUsageSchema>

/** The native color picker expects the full six-digit form. */
export function normalizeBrandHex(raw: string): string | undefined {
  const hex = raw.trim().replace(/^#/, "")
  if (!/^(?:[a-f\d]{3}|[a-f\d]{6})$/i.test(hex)) return undefined
  return `#${hex.length === 3 ? [...hex].map(digit => digit + digit).join("") : hex}`.toLowerCase()
}

export const brandHexMessage = "Enter a hex color such as #1A2B3C or #ABC."
export const brandHexSchema = z.string().refine(value => normalizeBrandHex(value) !== undefined, brandHexMessage)