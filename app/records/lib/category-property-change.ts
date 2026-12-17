import type { OptionColor } from "./select-option-colors"

export const basicCategoryPropertyTypes = {
  text: "Text", description: "Long text", number: "Number", date: "Date", boolean: "Checkbox",
  location: "Location", file: "File / URL", table: "Table",
} as const

export type MoveCategoryProperty = { kind: "move"; fieldId: string; targetId: string; placement: "before" | "after" }

/** Intents, never a reconstructed template. Stable field IDs identify existing properties. */
export type RecordCategoryPropertyChange =
  | { kind: "rename"; fieldId: string; label: string }
  | MoveCategoryProperty
  | { kind: "add"; fieldType: keyof typeof basicCategoryPropertyTypes; label: string }
  | { kind: "add"; fieldType: "select"; label: string; options: string[]; optionColors?: OptionColor[]; multiple?: boolean }

/** Resolves after publishing the saved category; rejects with a user-facing error on failure. */
export type SaveRecordCategoryProperty = (change: RecordCategoryPropertyChange) => Promise<void>