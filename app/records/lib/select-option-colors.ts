/** Options remain exact record values. Keep presentation in entries, not object keys:
 * even `__proto__`, whitespace and comma-containing labels are ordinary options. */
export type OptionColor = { value: string; color: string }
export type SelectColorSettings = { options?: string[]; optionColors?: OptionColor[]; multiple?: boolean }
export const MAX_SELECT_OPTIONS = 200

function isHex(value: unknown): value is string {
  return typeof value === "string" && value.length === 7 && /^#[\da-f]{6}$/i.test(value)
}

export function validOptionColors(options: unknown, entries: unknown): boolean {
  if (!Array.isArray(options) || !Array.isArray(entries) || entries.length > options.length) return false
  const remaining = new Set(options)
  for (const entry of entries) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry) || Object.keys(entry).length !== 2
      || !Object.hasOwn(entry, "value") || !Object.hasOwn(entry, "color") || !isHex(entry.color)
      || !remaining.delete(entry.value)) return false
  }
  return true
}

// Widely spaced successive hues, alternating brightness. The first 200 (the
// template limit) are distinct. Skip colors already explicitly chosen by the user.
function defaultColor(index: number): string {
  const hue = ((215 + index * 137) % 360) / 60
  const brightness = index % 2 ? 0.85 : 0.68
  const channel = (offset: number) => {
    const k = (hue + offset) % 6
    return Math.round(255 * brightness * (1 - 0.68 * Math.max(0, Math.min(k, 4 - k, 1))))
      .toString(16).padStart(2, "0")
  }
  return `#${channel(5)}${channel(3)}${channel(1)}`
}

const palette = Array.from({ length: MAX_SELECT_OPTIONS }, (_, index) => defaultColor(index))

export function newOptionColor(rows: OptionColor[]): string {
  const used = new Set(rows.map(row => row.color.toLowerCase()))
  return palette.find(color => !used.has(color)) ?? palette[0]
}

export function selectOptionRows({ options = [], optionColors }: SelectColorSettings): OptionColor[] {
  const entries = Array.isArray(optionColors) ? optionColors : []
  const saved = new Map<string, string>()
  for (const entry of entries) {
    if (entry && typeof entry.value === "string" && isHex(entry.color)) saved.set(entry.value, entry.color)
  }
  const assigned = options.map((option, i) => {
    // While typing, two draft rows can temporarily have the same label.
    const row = entries[i]
    return row?.value === option && isHex(row.color) ? row.color : saved.get(option)
  })
  const used = new Set(assigned.map(color => color?.toLowerCase()))
  const available = palette.filter(color => !used.has(color))
  let cursor = 0
  return options.map((value, i) => ({ value, color: assigned[i] ?? available[cursor++] ?? palette[0] }))
}

// A board/table can render many cells from the same immutable template snapshot.
const colorsByField = new WeakMap<SelectColorSettings, Map<string, string>>()
export function selectOptionColor(field: SelectColorSettings, value: string): string | undefined {
  let colors = colorsByField.get(field)
  if (!colors) {
    colors = new Map(selectOptionRows(field).map(row => [row.value, row.color]))
    colorsByField.set(field, colors)
  }
  return colors.get(value)
}

/** Choose the higher WCAG contrast ratio against this opaque sRGB background. */
export function optionColorStyle(color: string | undefined) {
  if (!isHex(color)) return undefined
  const [r, g, b] = [1, 3, 5].map(i => {
    const channel = parseInt(color.slice(i, i + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return { backgroundColor: color, color: (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05) ? "#000000" : "#ffffff" }
}