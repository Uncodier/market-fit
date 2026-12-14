import { brandFilename, brandSiteId, MAX_BRAND_FILE_BYTES } from "@/lib/branding/visual-references"
import { identifyCanvasUpload } from "@/lib/canvas/source-formats"
import { rasterizeBrandIcon } from "./rasterize-brand-icon"

export { brandReferenceUrl, MAX_BRAND_ARTWORK, MAX_BRAND_FILE_BYTES, type BrandVisualReferences } from "@/lib/branding/visual-references"

export async function uploadBrandReference(siteId: string, file: File, kind: "logo" | "icon" | "artwork"): Promise<string> {
  if (!brandSiteId.safeParse(siteId).success) throw new Error("Choose a project before uploading a reference.")
  if (!file.size || file.size > MAX_BRAND_FILE_BYTES) throw new Error("Choose a non-empty image no larger than 4 MiB.")
  const prefix = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const ico = prefix.length >= 6 && prefix[0] === 0 && prefix[1] === 0 && prefix[2] === 1 && prefix[3] === 0
  const mime = identifyCanvasUpload(prefix, "").mime
  const isIcon = ico && kind === "icon"
  if (!isIcon && !["image/png", "image/jpeg", "image/webp"].includes(mime)) throw new Error("Choose a PNG, JPEG, or WebP image, or an ICO file for the icon.")
  const response = await fetch("/api/settings/brand-references", {
    method: "POST", credentials: "same-origin", mode: "same-origin", redirect: "error", signal: AbortSignal.timeout(60_000),
    headers: { "Content-Type": isIcon ? "image/png" : mime, "X-Site-Id": siteId },
    body: isIcon ? await rasterizeBrandIcon(file) : file,
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new Error(typeof body?.error === "string" ? body.error : "Could not upload the reference image.")
  }
  const result = brandFilename.safeParse((await response.json()).filename)
  if (!result.success) throw new Error("Could not confirm the uploaded reference image.")
  return result.data
}