import { validateScalarValue, validateTemplateFields, validateTemplateFieldUpdate } from "@/app/records/lib/template-validation"
import { formatRecordCurrency, recordFieldPresentation } from "@/app/records/lib/record-field-presentation"

const field = { id: "stable", name: "Storage Key", type: "number", required: true, min: 0, max: 5 }

describe("multiple select", () => {
  const single = { id: "tags", name: "Tags", type: "select", options: ["A,B", " A", "A", "__proto__"] }
  const multi = { ...single, multiple: true, required: true }

  it("allows only boolean opt-in on a select", () => {
    expect(validateTemplateFieldUpdate([single], [multi]).valid).toBe(true)
    expect(validateTemplateFields([{ ...single, multiple: false }]).valid).toBe(true)
    for (const invalid of [{ ...multi, multiple: "true" }, { ...field, multiple: true }, { ...multi, options: [] }]) {
      expect(validateTemplateFields([invalid]).valid).toBe(false)
    }
  })

  it("keeps option identities and historical single choices, and enforces requiredness", () => {
    for (const valid of [single.options, "A,B", ["__proto__", " A"]]) expect(validateScalarValue(multi, valid, true).valid).toBe(true)
    for (const invalid of [["A", "A"], ["A", "B"], "other", [["A"]], [7], [null], {}]) {
      expect(validateScalarValue(multi, invalid, false).valid).toBe(false)
    }
    for (const empty of [null, "", [], undefined]) {
      expect(validateScalarValue(multi, empty, false).valid).toBe(true)
      expect(validateScalarValue(multi, empty, true).valid).toBe(false)
      expect(validateScalarValue({ ...multi, required: false }, empty, true).valid).toBe(true)
    }
    expect(validateScalarValue(single, ["A"], false).valid).toBe(false)
  })
})

describe("relation cardinality", () => {
  const one = { id: "r", name: "Links", type: "relation", required: true }
  const many = { ...one, relationCardinality: "many" as const }
  const ids = Array.from({ length: 101 }, (_, i) => `aaaaaaaa-0000-4000-8000-${String(i).padStart(12, "0")}`)

  it("admits only relation fields with supported cardinality and target", () => {
    for (const valid of [one, many, { ...one, relationCardinality: "one" }]) expect(validateTemplateFields([valid]).valid).toBe(true)
    for (const invalid of [{ ...many, type: "text" }, { ...many, relationCardinality: null },
      { ...many, relationCardinality: "multiple" }, { ...many, relationTarget: "person" }]) {
      expect(validateTemplateFields([invalid]).valid).toBe(false)
    }
  })

  it("rejects scalar/list mismatches, malformed lists, semantic duplicates and oversized lists", () => {
    for (const invalid of [ids[0], "", null, [1], [[ids[0]]], ["bad"], ids, [ids[0], ids[0].toUpperCase()]]) {
      expect(validateScalarValue(many, invalid, false).valid).toBe(false)
    }
    expect(validateScalarValue(many, ids.slice(0, 100), true).valid).toBe(true)
    expect(validateScalarValue(one, ids[0], true).valid).toBe(true)
    expect(validateScalarValue(one, [ids[0]], false).valid).toBe(false)
  })

  it("treats [] and missing as empty for requiredness", () => {
    for (const empty of [[], undefined]) {
      expect(validateScalarValue(many, empty, false).valid).toBe(true)
      expect(validateScalarValue(many, empty, true).valid).toBe(false)
      expect(validateScalarValue({ ...many, required: false }, empty, true).valid).toBe(true)
    }
  })
})

it("adds and removes currency formatting without changing the storage key or numeric contract", () => {
  const money = { ...field, currency: { code: "MXN", display: "code" as const } }
  expect(recordFieldPresentation(money)).toBe("currency")
  expect(validateTemplateFieldUpdate([field], [money]).valid).toBe(true)
  expect(validateTemplateFieldUpdate([money], [field]).valid).toBe(true)
  expect(validateScalarValue(money, 0, true).valid).toBe(true)
  expect(validateScalarValue(money, "1.25", true).valid).toBe(false)
  expect(validateScalarValue(money, 6, true).valid).toBe(false)
  expect(formatRecordCurrency(1.25, money.currency)).toContain("MXN")
  expect(formatRecordCurrency(null, money.currency)).toBeUndefined()
})

it("rejects malformed currency metadata and currency metadata on non-numeric fields", () => {
  for (const currency of [{ code: "MX", display: "code" }, { code: "USD", display: "custom" }, { code: "USD", display: "code", extra: true }]) {
    expect(validateTemplateFields([{ ...field, currency }]).valid).toBe(false)
  }
  expect(validateTemplateFields([{ id: "x", name: "Title", type: "text", currency: { code: "USD", display: "symbol" } }]).valid).toBe(false)
})

describe("record template validation", () => {
  it("hides omitted fields without changing their original contract or allowing storage key reuse", () => {
    const hidden = { ...field, hidden: true, required: false }
    expect(validateTemplateFieldUpdate([field], [])).toEqual({ valid: true, fields: [hidden] })
    expect(validateTemplateFieldUpdate([field], [{ ...field, hidden: true, type: "text", min: undefined, max: undefined }]))
      .toEqual({ valid: true, fields: [hidden] })
    expect(validateTemplateFieldUpdate([hidden], [{ ...field, id: "different" }]).valid).toBe(false)
    expect(validateTemplateFieldUpdate([], [hidden]).valid).toBe(false)
    expect(validateTemplateFields([{ ...field, hidden: "true" }]).valid).toBe(false)
  })

  it("preserves legacy human-readable keys and optional display labels", () => {
    expect(validateTemplateFields([{ ...field, label: "Visible label" }]).valid).toBe(true)
    expect(validateTemplateFields([
      { id: "ai-feedback-rating", name: "Rating", type: "select", options: ["Like", "Dislike", "Error"] },
      { id: "ai-feedback-source", name: "Source", type: "select", options: ["Robots", "Chat"] },
    ]).valid).toBe(true)
  })
  it.each([
    null, {}, [{ ...field, id: "" }], [{ ...field, name: "__proto__" }],
    [field, field], [{ ...field, type: "unknown" }], [{ ...field, required: "true" }],
    [{ ...field, min: 9 }], [{ ...field, max: Infinity }],
    [{ id: "x", name: "Choice", type: "select", options: ["A", "A"] }],
    [{ id: "x", name: "Link", type: "relation", relationTarget: "users" }],
    [{ id: "x", name: "Link", type: "relation", targetCategoryId: "bad" }],
  ])("rejects malformed schemas %j", fields => {
    expect(validateTemplateFields(fields).valid).toBe(false)
  })
  it("keeps storage keys immutable and defers value compatibility to PostgreSQL", () => {
    expect(validateTemplateFieldUpdate([field], [{ ...field, label: "New label" }]).valid).toBe(true)
    expect(validateTemplateFieldUpdate([field], [{ ...field, name: "New key" }]).valid).toBe(false)
    expect(validateTemplateFieldUpdate([field], []).valid).toBe(true)
    expect(validateTemplateFieldUpdate(null, [field]).valid).toBe(true)
    expect(validateTemplateFieldUpdate([field], [{ id: field.id, name: field.name, type: "text" }]).valid).toBe(true)
    expect(validateTemplateFieldUpdate([field], [{ ...field, max: 4 }]).valid).toBe(true)
    const link = { id: "link", name: "Link", type: "relation", relationTarget: "lead" }
    expect(validateTemplateFieldUpdate([link], [{ ...link, relationTarget: "supplier" }]).valid).toBe(true)
  })
  it("still rejects introducing person fields", () => {
    expect(validateTemplateFieldUpdate([], [{ id: "p", name: "Person", type: "relation", relationTarget: "person" }]).valid).toBe(false)
  })
})

describe("record scalar validation", () => {
  it("does not confuse zero, false, and unset", () => {
    expect(validateScalarValue(field, 0, true).valid).toBe(true)
    expect(validateScalarValue({ id: "b", name: "Boolean", type: "boolean", required: true }, false, true).valid).toBe(true)
    expect(validateScalarValue(field, null, true).valid).toBe(false)
    expect(validateScalarValue(field, undefined, false).valid).toBe(true)
  })
  it.each(["1", NaN, Infinity, -1, 6, {}, []])("rejects nonnumeric/out-of-range input %j", value => {
    expect(validateScalarValue(field, value, true).valid).toBe(false)
  })
  it("enforces closed enums and text bounds", () => {
    const select = { id: "s", name: "State", type: "select", options: ["Open"] }
    expect(validateScalarValue(select, "Other", false).valid).toBe(false)
    expect(validateScalarValue(select, "Open", false).valid).toBe(true)
    expect(validateScalarValue({ id: "t", name: "Text", type: "text", minLength: 2, maxLength: 4 }, "x", false).valid).toBe(false)
  })
  it("accepts date-only and legacy timestamps but rejects rolled-over dates", () => {
    const date = { id: "d", name: "Date", type: "date" }
    for (const value of ["2024-02-29", "2024-02-29T10:20:00.000Z"]) expect(validateScalarValue(date, value, false).valid).toBe(true)
    for (const value of ["2025-02-29", "2024-13-01", "tomorrow", "2024-02-30T00:00:00Z"]) expect(validateScalarValue(date, value, false).valid).toBe(false)
  })
  it("preserves the editable table widget array-of-rows contract", () => {
    const table = { id: "t", name: "Table", type: "table" }
    expect(validateScalarValue(table, [], false).valid).toBe(true)
    expect(validateScalarValue(table, [{ "Column 1": "Text", "Column 2": 0 }], true).valid).toBe(true)
    expect(validateScalarValue(table, [{ nested: {} }], false).valid).toBe(false)
    for (const row of [0, false, null, "text", [], { nested: [] }, { invalid: Infinity }]) {
      expect(validateScalarValue(table, [row], false).valid).toBe(false)
    }
    expect(validateScalarValue(table, [{ empty: null, checked: false, count: 0, text: "" }], false).valid).toBe(true)
    expect(validateScalarValue({ ...table, required: true }, [], true).valid).toBe(false)
  })
})