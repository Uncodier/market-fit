import type { SiteSettings } from "./site-types"
import { visualReferencesSchema } from "@/lib/branding/visual-references"

/** Visual References and the text branding form own separate parts of one JSON column. */
export function mergeBrandingSettings(stored: unknown, patch: NonNullable<SiteSettings["branding"]>) {
  const existing: unknown = typeof stored === "string" ? JSON.parse(stored) : stored
  const merged = { ...(existing && typeof existing === "object" && !Array.isArray(existing) ? existing : {}), ...patch }
  if (patch.visual_references !== undefined) merged.visual_references = visualReferencesSchema.parse(patch.visual_references)
  return merged
}