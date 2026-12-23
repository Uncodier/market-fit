import { directBillingPlan } from "@/lib/billing/direct-plan"
import { licensePlan } from "@/lib/license-entitlements"
import type { Site } from "@/app/context/site-types"

export function canBrandLauncher(site?: Site | null) {
  return !!site && site.billing_read_status !== "unavailable"
    && licensePlan(directBillingPlan(site.billing)) !== "commission"
}

export function savedLauncherMask(site: Site, value?: string) {
  const previous = site.settings?.channels?.website?.chat_launcher_mask ?? ""
  if (!canBrandLauncher(site) || value === undefined) return previous
  if (value && !/^v1:[A-Za-z0-9+/]{2731}=$/.test(value)) throw new Error("Invalid chat icon")
  return value
}

export function launcherInk(accent: string) {
  const [r, g, b] = (accent.slice(1).match(/../g) ?? []).map(pair => {
    const n = parseInt(pair, 16) / 255
    return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > Math.sqrt(0.0525) - 0.05 ? 0 : 255
}

// Wire format shared with the tracking SDK: high nibble first, 64x64 alpha.
export function packLauncherMask(pixels: Uint8ClampedArray) {
  let packed = ""
  let visible = false
  let transparent = false
  for (let i = 3; i < pixels.length; i += 8) {
    const a = Math.round(pixels[i] / 17)
    const b = Math.round(pixels[i + 4] / 17)
    visible ||= a > 0 || b > 0
    transparent ||= a === 0 || b === 0
    packed += String.fromCharCode((a << 4) | b)
  }
  if (!visible || !transparent) throw new Error("Use a visible icon with a transparent background.")
  return `v1:${btoa(packed)}`
}

// Measure the source, not the transparent bars introduced by fitting a rectangle
// in a square. A diagonal logo can legitimately touch all four corners.
export function launcherBounds(pixels: Uint8ClampedArray, width: number, height: number) {
  let left = width, top = height, right = -1, bottom = -1
  let transparent = false, peak = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = pixels[4 * (y * width + x) + 3]
      if (alpha < 9) transparent = true
      if (alpha < 16) continue
      peak = Math.max(peak, alpha)
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x)
      bottom = Math.max(bottom, y)
    }
  }
  if (peak < 64) throw new Error("Choose a visible icon with stronger opacity.")
  if (!transparent) throw new Error("Choose a logo with a transparent background.")
  return { left, top, width: right - left + 1, height: bottom - top + 1 }
}

export async function readLauncherMask(file: File) {
  if (!file.size || file.size > 512 * 1024 || !["image/png", "image/svg+xml"].includes(file.type)) {
    throw new Error("Choose a PNG or SVG up to 512 KiB.")
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (file.type === "image/png") {
    const header = new DataView(bytes.buffer)
    if (bytes.length < 24 || header.getUint32(0) !== 0x89504e47 || header.getUint32(4) !== 0x0d0a1a0a
      || header.getUint32(16) > 4096 || header.getUint32(20) > 4096) {
      throw new Error("Use a valid PNG up to 4096 × 4096 pixels.")
    }
  } else {
    const svg = new TextDecoder().decode(bytes)
    if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet|@import|@keyframes/i.test(svg)) {
      throw new Error("Choose a static SVG with no embedded images or scripts.")
    }
    const doc = new DOMParser().parseFromString(svg, "image/svg+xml")
    if (doc.documentElement.localName !== "svg" || doc.documentElement.namespaceURI !== "http://www.w3.org/2000/svg"
      || doc.querySelector("parsererror")) throw new Error("Choose a valid SVG file.")
    for (const node of Array.from(doc.getElementsByTagName("*"))) {
      if (/^(script|foreignObject|image|feImage|animate\w*|set|iframe)$/i.test(node.localName)
        || Array.from(node.attributes).some(attr => /^on/i.test(attr.localName)
          || (attr.localName === "href" && !attr.value.trim().startsWith("#")))) {
        throw new Error("Choose a static SVG with no embedded images or scripts.")
      }
    }
  }

  // Decode in image mode only, never insert uploaded markup into the document.
  const image = new Image()
  const url = URL.createObjectURL(file)
  try {
    image.src = url
    await image.decode()
    const w = image.naturalWidth, h = image.naturalHeight
    if (!w || !h || Math.max(w, h) > 4096) throw new Error("Use an image up to 4096 × 4096 pixels.")
    const canvas = document.createElement("canvas")
    // Bound analysis memory to 1 MiB, then resample from the original image.
    const sample = Math.min(1, 512 / Math.max(w, h))
    canvas.width = Math.max(1, Math.round(w * sample))
    canvas.height = Math.max(1, Math.round(h * sample))
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("Image preview is unavailable.")
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    const bounds = launcherBounds(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)
    const dx = w / canvas.width, dy = h / canvas.height
    const sw = bounds.width * dx, sh = bounds.height * dy
    const scale = 60 / Math.max(sw, sh)
    canvas.width = canvas.height = 64
    ctx.imageSmoothingQuality = "high"
    ctx.drawImage(image, bounds.left * dx, bounds.top * dy, sw, sh,
      (64 - sw * scale) / 2, (64 - sh * scale) / 2, sw * scale, sh * scale)
    return packLauncherMask(ctx.getImageData(0, 0, 64, 64).data)
  } finally {
    URL.revokeObjectURL(url)
  }
}