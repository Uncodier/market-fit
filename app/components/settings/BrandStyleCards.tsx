import { useState } from "react"
import { useFormContext } from "react-hook-form"
import { brandColorKeys, brandFontKeys, normalizeBrandHex, type BrandColorKey } from "@/lib/branding/style-usage"
import { ColorInput } from "../ui/color-input"
import { FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "../ui/form"
import { Palette, Type } from "../ui/icons"
import { Input } from "../ui/input"
import { SectionCard, SectionCardContent, SectionCardFooter, SectionCardHeader } from "../ui/section-card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select"
import { BrandUsagePicker } from "./BrandUsagePicker"
import { colorFields, fontFields } from "./brand-style-fields"
import type { SiteFormValues } from "./form-schema"

function BrandColorField({ colorKey }: { colorKey: BrandColorKey }) {
  const { control, trigger } = useFormContext<SiteFormValues>()
  const [editingHex, setEditingHex] = useState(false)
  const { label, fallback } = colorFields[colorKey]
  return (
    <li className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 py-3 first:pt-0 last:pb-0">
      <FormField control={control} name={`branding.${colorKey}`} render={({ field }) => (
        <FormItem>
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3">
            <ColorInput
              aria-label={`Choose ${label}`}
              value={normalizeBrandHex(field.value ?? fallback) ?? fallback}
              showHexValue={false}
              onChange={event => {
                field.onChange(event.target.value)
                void trigger(field.name)
              }}
            />
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
              <FormLabel>{label}</FormLabel>
              {editingHex ? <FormControl>
                <Input
                  {...field}
                  autoFocus
                  value={field.value ?? fallback}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="#1A2B3C"
                  className="w-24 max-w-full font-mono"
                  onKeyDown={event => {
                    if (event.key === "Enter") {
                      event.preventDefault()
                      event.currentTarget.blur()
                    }
                  }}
                  onBlur={event => {
                    const hex = normalizeBrandHex(event.currentTarget.value)
                    if (hex) {
                      field.onChange(hex)
                      setEditingHex(false)
                    }
                    field.onBlur()
                    void trigger(field.name)
                  }}
                />
              </FormControl> : <FormControl>
                <button type="button" ref={field.ref} className="rounded px-1 font-mono text-sm hover:underline focus-visible:ring-2"
                  aria-label={`Edit hex for ${label}`} onClick={() => setEditingHex(true)}>
                  {field.value ?? fallback}
                </button>
              </FormControl>}
            </div>
          </div>
          <FormMessage />
        </FormItem>
      )} />
      <BrandUsagePicker styleKey={colorKey} label={label} colorRow />
    </li>
  )
}

export function BrandStyleCards({ savingCard, onSave }: { savingCard: string | null; onSave: (id: string) => void }) {
  const { control, formState: { isDirty } } = useFormContext<SiteFormValues>()
  return (
    <>
      <SectionCard id="color-palette">
        <SectionCardHeader
          title={<span className="flex items-center gap-2"><Palette className="h-5 w-5" />Color Palette</span>}
          description="Choose a swatch or click its hex value to edit it. Add usage rules, then save the palette."
        />
        <SectionCardContent>
          <ul aria-label="Brand colors" className="flex flex-col divide-y divide-border/50">
            {brandColorKeys.map(key => <BrandColorField key={key} colorKey={key} />)}
          </ul>
        </SectionCardContent>
        <SectionCardFooter dirty={isDirty} saving={savingCard === "color-palette"} onSave={() => onSave("color-palette")} />
      </SectionCard>

      <SectionCard id="typography">
        <SectionCardHeader
          title={<span className="flex items-center gap-2"><Type className="h-5 w-5" />Typography</span>}
          description="Name your fonts, add usage rules, then save your typography settings."
        />
        <SectionCardContent>
          <div className="grid gap-5 sm:grid-cols-2">
            {brandFontKeys.map(key => {
              const { label, description, placeholder } = fontFields[key]
              return (
                <div key={key} className="min-w-0">
                  <FormField control={control} name={`branding.${key}`} render={({ field }) => (
                    <FormItem>
                      <FormLabel>{label}</FormLabel>
                      <FormDescription>{description}</FormDescription>
                      <FormControl><Input {...field} value={field.value ?? ""} placeholder={placeholder} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <BrandUsagePicker styleKey={key} label={label} />
                </div>
              )
            })}
          </div>
          <FormField control={control} name="branding.font_size_scale" render={({ field }) => (
            <FormItem>
              <FormLabel>Font Size Scale</FormLabel>
              <FormDescription>Overall scale for typography sizing</FormDescription>
              <Select value={field.value ?? "medium"} onValueChange={field.onChange}>
                <FormControl><SelectTrigger className="h-11"><SelectValue placeholder="Select font size scale" /></SelectTrigger></FormControl>
                <SelectContent>
                  <SelectItem value="small">Small - Compact typography</SelectItem>
                  <SelectItem value="medium">Medium - Balanced typography</SelectItem>
                  <SelectItem value="large">Large - Spacious typography</SelectItem>
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )} />
        </SectionCardContent>
        <SectionCardFooter dirty={isDirty} saving={savingCard === "typography"} onSave={() => onSave("typography")} />
      </SectionCard>
    </>
  )
}