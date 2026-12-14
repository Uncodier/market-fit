import { useEffect, useRef } from "react"
import isEqual from "lodash/isEqual"
import type { UseFormReturn } from "react-hook-form"
import type { SiteFormValues } from "./form-schema"
import { GENERAL_FIELDS, COMPANY_FIELDS } from "./settings-card-fields"

/** Optional site detail can arrive after initial render. Only rebase untouched card fields. */
export function useSettingsCardHydration(form: UseFormReturn<SiteFormValues>, incoming?: Partial<SiteFormValues>) {
  const previous = useRef(incoming)
  useEffect(() => {
    if (!incoming || previous.current === incoming) return
    const last = previous.current
    previous.current = incoming
    for (const field of [...GENERAL_FIELDS, ...COMPANY_FIELDS]) {
      const next = incoming[field]
      if (next === undefined || isEqual(last?.[field], next) || !isEqual(form.getValues(field), form.formState.defaultValues?.[field])) continue
      form.register(field)
      form.resetField(field, { defaultValue: next, keepTouched: true })
    }
  }, [form, incoming])
}
