import { newOptionColor, optionColorStyle, selectOptionColor, selectOptionRows } from "@/app/records/lib/select-option-colors"
import { validateScalarValue, validateTemplateFields, validateTemplateFieldUpdate } from "@/app/records/lib/template-validation"

const field = { id: "tier", name: "Tier", type: "select", options: ["__proto__", " Ready ", "Ready", "ready", "A,B", "Multi\nline"] }

it("gives all 200 supported options distinct repeatable defaults with WCAG AA text contrast", () => {
  const options = Array.from({ length: 200 }, (_, i) => String(i))
  const colors = selectOptionRows({ options })
  expect(new Set(colors.map(row => row.color)).size).toBe(200)
  expect(selectOptionRows({ options: [...options] })).toEqual(colors)
  for (const color of [...colors.map(row => row.color), "#777777", "#767676", "#000000", "#ffffff", "#00FF00"]) {
    const style = optionColorStyle(color)!
    const [r, g, b] = color.slice(1).match(/../g)!.map(hex => parseInt(hex, 16) / 255)
      .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    const background = 0.2126 * r + 0.7152 * g + 0.0722 * b
    const foreground = style.color === "#ffffff" ? 1 : 0
    expect((Math.max(background, foreground) + 0.05) / (Math.min(background, foreground) + 0.05)).toBeGreaterThanOrEqual(4.5)
  }
})

it("reserves explicit colors, matches exact strings across reorder and never changes stored values", () => {
  const legacy = selectOptionRows(field)
  const custom = { ...field, optionColors: [{ value: "Ready", color: legacy[0].color.toUpperCase() }] }
  const rows = selectOptionRows(custom)
  expect(new Set(rows.map(row => row.color.toLowerCase())).size).toBe(rows.length)
  expect(rows[2].color).toBe(custom.optionColors[0].color)
  expect(rows.some(row => row.color.toLowerCase() === newOptionColor(rows))).toBe(false)
  const edited = { ...field, options: [...field.options].reverse(), optionColors: rows }
  expect(selectOptionRows(edited)).toEqual([...rows].reverse())
  expect(validateTemplateFieldUpdate([field], [edited])).toEqual({ valid: true, fields: [edited] })
  for (const row of rows) {
    expect(selectOptionColor(edited, row.value)).toBe(row.color)
    expect(validateScalarValue(edited, row.value, true).valid).toBe(true)
    expect(validateScalarValue(edited, row, true).valid).toBe(false)
  }
  expect(selectOptionColor(edited, "no longer configured")).toBeUndefined()
})

it("rejects unconfigured, repeated, non-select or malformed metadata on write; never paints arbitrary CSS on read", () => {
  const entry = { value: "__proto__", color: "#112233" }
  expect(validateTemplateFields([{ ...field, type: "text", optionColors: [entry] }]).valid).toBe(false)
  for (const invalid of [null, "red", "#abc", "#abcd1234", "#123456\n", "url(https://example.com)", {}]) {
    const bad = { ...entry, color: invalid }
    expect(validateTemplateFields([{ ...field, optionColors: [bad] }]).valid).toBe(false)
    // Direct database readers can encounter metadata that bypassed the application validator.
    expect(selectOptionRows({ ...field, optionColors: [bad as typeof entry] })).toEqual(selectOptionRows(field))
  }
  for (const invalid of [null, {}, [null], [entry, entry], [{ ...entry, ignored: true }], [{ ...entry, value: "READY" }]]) {
    expect(validateTemplateFields([{ ...field, optionColors: invalid }]).valid).toBe(false)
  }
})