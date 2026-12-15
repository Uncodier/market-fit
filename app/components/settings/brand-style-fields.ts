import { brandColorKeys, type BrandColorKey, type BrandFontKey } from "@/lib/branding/style-usage"

export const brandColorPaths = brandColorKeys.map(key => `branding.${key}` as const)

export const colorFields: Record<BrandColorKey, { label: string; fallback: string }> = {
  primary_color: { label: "Primary Color", fallback: "#000000" },
  secondary_color: { label: "Secondary Color", fallback: "#666666" },
  accent_color: { label: "Accent Color", fallback: "#e0ff17" },
  success_color: { label: "Success Color", fallback: "#22c55e" },
  warning_color: { label: "Warning Color", fallback: "#f59e0b" },
  error_color: { label: "Error Color", fallback: "#ef4444" },
  background_color: { label: "Background Color", fallback: "#ffffff" },
  surface_color: { label: "Surface Color", fallback: "#f8fafc" },
}

export const fontFields: Record<BrandFontKey, { label: string; description: string; placeholder: string }> = {
  primary_font: { label: "Primary Font", description: "Main font for headings and important text", placeholder: "e.g., Inter, Roboto, Open Sans" },
  secondary_font: { label: "Secondary Font", description: "Font for body text and secondary content", placeholder: "e.g., Georgia, Times, serif" },
}
