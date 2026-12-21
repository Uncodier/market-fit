import cloneDeep from "lodash/cloneDeep"
import isEqual from "lodash/isEqual"
import { useWatch, type UseFormReturn } from "react-hook-form"
import type { SiteFormValues } from "./form-schema"

export type SettingsField = keyof SiteFormValues
export type SettingsCardSave = (data: SiteFormValues, fields?: readonly SettingsField[]) => boolean | void | Promise<boolean | void>
export const SITE_INFO_FIELDS = ["name", "url", "description", "logo_url", "default_locale"] as const
export const PROFILE_FIELDS = ["legal_name", "about", "company_size", "industry", "currency", "week_start"] as const
export const GENERAL_FIELDS = [...SITE_INFO_FIELDS, "resource_urls"] as const
export const COMPANY_FIELDS = [...PROFILE_FIELDS, "business_hours", "locations"] as const

export function dirtyCardFields(form: UseFormReturn<SiteFormValues>, fields: readonly SettingsField[]) {
  // RHF can omit dirtyFields entries for arrays whose last input was removed.
  return fields.filter(field => !isEqual(form.getValues(field), form.formState.defaultValues?.[field]))
}

export function useDirtyCard(form: UseFormReturn<SiteFormValues>, fields: readonly SettingsField[]) {
  useWatch({ control: form.control, name: fields })
  return dirtyCardFields(form, fields).length > 0
}

export async function saveCardFields(form: UseFormReturn<SiteFormValues>, fields: readonly SettingsField[], save?: SettingsCardSave) {
  const dirty = dirtyCardFields(form, fields)
  if (!save || !dirty.length) return false
  const submitted = form.getValues()
  for (const field of dirty) Object.assign(submitted, { [field]: cloneDeep(submitted[field]) })
  if (await save(submitted, dirty) === false) return false
  for (const field of dirty) {
    const latest = cloneDeep(form.getValues(field))
    // Array roots can consist entirely of child inputs. Register the root so
    // resetField can advance its baseline without resetting the rest of the form.
    form.register(field)
    form.resetField(field, { defaultValue: submitted[field], keepTouched: true, keepError: true })
    if (!isEqual(latest, submitted[field])) form.setValue(field, latest, { shouldDirty: true })
  }
  return true
}
