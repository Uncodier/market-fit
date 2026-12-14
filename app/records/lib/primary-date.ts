type TemplateField = { id: string; type: string; name: string; hidden?: boolean }

export function primaryDateField<T extends TemplateField>(fields: readonly T[], id?: string | null) {
  return id ? fields.find(field => field?.id === id && field.type === "date" && !field.hidden) : undefined
}