import { getRelationTargetConfig } from "./relation-target"
import { recordUuid } from "./record-uuid"
import { MAX_RELATION_IDS, type RelationCardinality } from "./relation-values"
import { isRecordCurrency, type RecordCurrency } from "./record-field-presentation"
import { hideRecordField } from "./field-visibility"
import { MAX_SELECT_OPTIONS, validOptionColors, type OptionColor } from "./select-option-colors"

export type Validation = { valid: true } | { valid: false; error: string }
export type ValidatedTemplateField = {
  id: string
  name: string
  type: string
  label?: string
  hidden?: boolean
  required?: boolean
  min?: number
  max?: number
  minLength?: number
  maxLength?: number
  options?: string[]
  multiple?: boolean
  optionColors?: OptionColor[]
  relationTarget?: string
  relationCardinality?: RelationCardinality
  targetCategoryId?: string
  currency?: RecordCurrency
  aiPreview?: { enabled?: boolean; promptTemplate?: string }
  [key: string]: unknown
}
export type TemplateValidation =
  | { valid: true; fields: ValidatedTemplateField[] }
  | { valid: false; error: string }

export { recordUuid }
const types = new Set(["text", "description", "number", "date", "select", "boolean", "location", "relation", "file", "table"])
const textTypes = new Set(["text", "description", "location", "file"])
const unsafeKeys = new Set(["__proto__", "prototype", "constructor"])

export function isRecordObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
}

// Options are also stored record values. Check for whitespace-only entries,
// but never trim, split or fold case when comparing their identities.
export function recordSelectOptionsError(options: unknown): string | undefined {
  if (!Array.isArray(options) || !options.length) return "Add at least one select option."
  if (options.length > MAX_SELECT_OPTIONS) return `Use at most ${MAX_SELECT_OPTIONS} select options.`
  const seen = new Set<string>()
  for (const [index, option] of options.entries()) {
    if (typeof option !== "string" || !option.trim()) return `Option ${index + 1} must not be blank.`
    if (option.length > 1000) return `Option ${index + 1} exceeds the 1,000-character limit.`
    if (seen.has(option)) return `Option ${index + 1} is a duplicate. Enter a different value or remove it.`
    seen.add(option)
  }
}

export function validateTemplateFields(fields: unknown): TemplateValidation {
  if (!Array.isArray(fields) || fields.length > 200) return { valid: false, error: "Template fields must be an array of at most 200 fields" }
  const ids = new Set<string>()
  const names = new Set<string>()
  for (const field of fields) {
    if (!isRecordObject(field)) return { valid: false, error: "Invalid template field" }
    for (const key of ["id", "name"] as const) {
      const value = field[key]
      if (typeof value !== "string" || !value.trim() || value.length > 240 || unsafeKeys.has(value)) {
        return { valid: false, error: `Each field needs a valid ${key}` }
      }
    }
    const name = field.name as string
    if (ids.has(field.id as string) || names.has(name)) return { valid: false, error: "Field IDs and storage names must be unique" }
    ids.add(field.id as string)
    names.add(name)
    const fail = (reason: string): TemplateValidation => ({ valid: false, error: `${name}: ${reason}` })
    if (typeof field.type !== "string" || !types.has(field.type)) return fail("unsupported field type")
    if (field.currency !== undefined && (field.type !== "number" || !isRecordCurrency(field.currency))) {
      return fail("currency requires a number field, a valid three-letter currency code, and a display format")
    }
    if (field.label !== undefined && (typeof field.label !== "string" || !field.label.trim() || field.label.length > 240)) return fail("invalid display label")
    if (field.hidden !== undefined && typeof field.hidden !== "boolean") return fail("hidden must be a boolean")
    if (field.required !== undefined && typeof field.required !== "boolean") return fail("required must be a boolean")
    for (const bound of ["min", "max", "minLength", "maxLength"] as const) {
      const value = field[bound]
      if (value === undefined) continue
      if (typeof value !== "number" || !Number.isFinite(value)) return fail(`invalid ${bound}`)
      if (bound.endsWith("Length")) {
        if (!textTypes.has(field.type) || !Number.isInteger(value) || value < 0) return fail(`invalid ${bound}`)
      } else if (field.type !== "number") return fail(`${bound} is only supported for numbers`)
    }
    if (typeof field.min === "number" && typeof field.max === "number" && field.min > field.max) return fail("min exceeds max")
    if (typeof field.minLength === "number" && typeof field.maxLength === "number" && field.minLength > field.maxLength) return fail("minLength exceeds maxLength")
    if (field.multiple !== undefined && (field.type !== "select" || typeof field.multiple !== "boolean")) {
      return fail("multiple must be a boolean on a select field")
    }
    if (field.type === "select") {
      const error = recordSelectOptionsError(field.options)
      if (error) return fail(error)
    }
    if (field.optionColors !== undefined && (field.type !== "select" || !validOptionColors(field.options, field.optionColors))) {
      return fail("option colors must be unique entries for configured select options with six-digit hex colors")
    }
    if (field.type === "relation") {
      const target = field.relationTarget ?? "lead"
      if (field.relationCardinality !== undefined && field.relationCardinality !== "one" && field.relationCardinality !== "many") return fail("invalid relation cardinality")
      if (target === "person" && field.relationCardinality === "many") return fail("many person links are unsupported")
      // Legacy person definitions remain readable; new links are never admitted.
      if (typeof target !== "string" || (target !== "person" && !getRelationTargetConfig(target))) return fail("unsupported relation target")
      if (field.targetCategoryId !== undefined && (target !== "record" || typeof field.targetCategoryId !== "string" || !recordUuid.test(field.targetCategoryId))) return fail("invalid target category")
    } else if (field.relationTarget !== undefined || field.targetCategoryId !== undefined || field.relationCardinality !== undefined) return fail("relation configuration requires a relation field")
  }
  return { valid: true, fields: fields as ValidatedTemplateField[] }
}

/** Validate definitions here; the database checks compatibility with persisted values. */
export function validateTemplateFieldUpdate(previous: unknown, next: unknown): TemplateValidation {
  const result = validateTemplateFields(next)
  if (!result.valid) return result
  if (previous === null) previous = [] // Nullable legacy templates have no fields.
  if (!Array.isArray(previous)) return { valid: false, error: "Existing template is invalid" }
  const previousById = new Map<unknown, ValidatedTemplateField>()
  for (const old of previous) {
    if (!isRecordObject(old)) return { valid: false, error: "Existing template is invalid" }
    previousById.set(old.id, old as ValidatedTemplateField)
  }
  const fields: ValidatedTemplateField[] = []
  for (const field of result.fields) {
    const old = previousById.get(field.id)
    if (old && field.name !== old.name) return { valid: false, error: "Existing field storage names are immutable; edit the display label instead" }
    if (field.hidden && !old) return { valid: false, error: "Save the field before hiding it" }
    if (field.relationTarget === "person" && (!old || old.relationTarget !== "person")) return { valid: false, error: "New person fields are unsupported" }
    fields.push(field.hidden && old ? hideRecordField(old) : field)
    previousById.delete(field.id)
  }
  // An omitted saved field is hidden, not dropped. Its name stays reserved so
  // historic values cannot be accidentally picked up by a different field.
  fields.push(...Array.from(previousById.values(), hideRecordField))
  return validateTemplateFields(fields)
}

export function validateScalarValue(field: ValidatedTemplateField, value: unknown, requireValue: boolean): Validation {
  const fail = (reason: string): Validation => ({ valid: false, error: `${field.label || field.name}: ${reason}` })
  if (field.type === "relation" && field.relationCardinality === "many" && value !== undefined) {
    if (!Array.isArray(value) || value.length > MAX_RELATION_IDS) return fail(`must be a list of up to ${MAX_RELATION_IDS} entity IDs`)
    const seen = new Set<string>()
    for (const id of value) {
      if (typeof id !== "string" || !recordUuid.test(id)) return fail("must contain only entity IDs")
      if (seen.has(id.toLowerCase())) return fail("entity IDs must be unique")
      seen.add(id.toLowerCase())
    }
    return requireValue && field.required && !value.length ? fail("is required") : { valid: true }
  }
  if (value === undefined || value === null || value === "") {
    return requireValue && field.required ? fail("is required") : { valid: true }
  }
  if (textTypes.has(field.type)) {
    if (typeof value !== "string") return fail("must be text")
    if (requireValue && field.required && !value.trim()) return fail("is required")
    if (field.minLength !== undefined && value.length < field.minLength) return fail("is too short")
    if (field.maxLength !== undefined && value.length > field.maxLength) return fail("is too long")
  } else if (field.type === "number") {
    if (typeof value !== "number" || !Number.isFinite(value)) return fail("must be a finite number")
    if (field.min !== undefined && value < field.min) return fail("is below the minimum")
    if (field.max !== undefined && value > field.max) return fail("exceeds the maximum")
  } else if (field.type === "boolean" && typeof value !== "boolean") return fail("must be a boolean")
  else if (field.type === "select") {
    if (field.multiple && Array.isArray(value)) {
      const options = new Set(field.options)
      if (value.length > options.size || new Set(value).size !== value.length || !Array.from(value).every(item => options.has(item))) {
        return fail("must contain only distinct configured options")
      }
      if (requireValue && field.required && !value.length) return fail("is required")
    } else if (typeof value !== "string" || !field.options?.includes(value)) return fail("must be one of the configured options")
  } else if (field.type === "date") {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(value)
      || !Number.isFinite(Date.parse(value))) return fail("must be a valid date")
    const day = value.slice(0, 10)
    if (new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) !== day) return fail("must be a valid calendar date")
  } else if (field.type === "relation" && (typeof value !== "string" || !recordUuid.test(value))) return fail("must be a single entity ID")
  else if (field.type === "table") {
    if (!Array.isArray(value) || value.length > 1000 || value.some(row => !isRecordObject(row)
      || Object.keys(row).length > 200 || Object.entries(row).some(([key, cell]) => unsafeKeys.has(key)
        || !(cell === null || typeof cell === "string" || typeof cell === "boolean" || (typeof cell === "number" && Number.isFinite(cell)))))) {
      return fail("must be a table of scalar cells")
    }
    if (requireValue && field.required && value.length === 0) return fail("is required")
  }
  return { valid: true }
}