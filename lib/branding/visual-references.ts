import { z } from "zod"

export const MAX_BRAND_ARTWORK = 4
export const MAX_BRAND_FILE_BYTES = 4 * 1024 * 1024
export const brandSiteId = z.string().length(36).regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
export const brandFilename = z.string().length(41).regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.webp$/)
export const visualReferencesSchema = z.object({
  logo: brandFilename.optional(),
  icon: brandFilename.optional(),
  artwork: z.array(brandFilename).max(MAX_BRAND_ARTWORK).optional(),
}).strict()

export type BrandVisualReferences = z.infer<typeof visualReferencesSchema>

export function readBrandReferences(value: unknown): BrandVisualReferences {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  const { logo, icon, artwork } = value as Record<string, unknown>
  const isFile = (file: unknown): file is string => brandFilename.safeParse(file).success
  return {
    ...(isFile(logo) && { logo }),
    ...(isFile(icon) && { icon }),
    ...(Array.isArray(artwork) && { artwork: artwork.slice(0, MAX_BRAND_ARTWORK).filter(isFile) }),
  }
}

export function brandObjectPath(siteId: string, filename: string): string {
  return `brand-references/${brandSiteId.parse(siteId).toLowerCase()}/${brandFilename.parse(filename)}`
}

export function brandReferenceUrl(siteId: string, filename: string): string | undefined {
  try {
    const base = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || "")
    if (base.username || base.password || base.search || base.hash || base.pathname !== "/") return
    if (base.protocol !== "https:" && !(base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname))) return
    return `${base.origin}/storage/v1/object/public/assets/${brandObjectPath(siteId, filename)}`
  } catch { return undefined }
}