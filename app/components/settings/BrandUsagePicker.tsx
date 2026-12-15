import { useState } from "react"
import { useFormContext, useWatch } from "react-hook-form"
import type { BrandStyleKey, BrandUsageExamples } from "@/lib/branding/style-usage"
import { Button } from "../ui/button"
import { PlusCircle, Trash2 } from "../ui/icons"
import { Input } from "../ui/input"
import { Switch } from "../ui/switch"
import type { SiteFormValues } from "./form-schema"

type Usage = NonNullable<BrandUsageExamples[BrandStyleKey]>
type Row = { id: number; text: string; kind: keyof Usage }

function readRows(value: Usage | undefined): Row[] {
  return (["dos", "donts"] as const).flatMap(kind => (value?.[kind] ?? []).map(text => ({ text, kind })))
    .map((row, id) => ({ ...row, id }))
}

// Row IDs, blank drafts and editing whitespace stay in the editor, not in branding JSON.
function toUsage(rows: Row[]): Usage {
  const rules = new Map<string, { text: string; kind: keyof Usage }>()
  for (const { text: raw, kind } of rows) {
    const text = raw.trim()
    if (text) rules.set(text.toLowerCase(), { text, kind })
  }
  const usage: Usage = { dos: [], donts: [] }
  for (const { text, kind } of rules.values()) usage[kind].push(text)
  return usage
}

export function BrandUsagePicker({ styleKey, label, colorRow = false }: {
  styleKey: BrandStyleKey
  label: string
  colorRow?: boolean
}) {
  const { control, setValue } = useFormContext<SiteFormValues>()
  const path = `branding.usage_examples.${styleKey}` as const
  const value = useWatch({ control, name: path })
  const [rows, setRows] = useState(() => readRows(value))
  const [focusId, setFocusId] = useState<number | null>(null)
  // Honor external form resets without remounting inputs as the user types.
  const signature = JSON.stringify(value ?? null)
  const [expected, setExpected] = useState(signature)
  if (expected !== signature) {
    setExpected(signature)
    setRows(readRows(value))
    setFocusId(null)
  }

  function updateRows(next: Row[]) {
    setRows(next)
    const usage = toUsage(next)
    if (!value && !usage.dos.length && !usage.donts.length) return
    const nextSignature = JSON.stringify(usage)
    if (signature !== nextSignature) {
      setExpected(nextSignature)
      setValue(path, usage, { shouldDirty: true })
    }
  }

  function addRow() {
    const id = (rows[rows.length - 1]?.id ?? -1) + 1
    setFocusId(id)
    setRows([...rows, { id, text: "", kind: "dos" }])
  }

  return (
    <>
      <div className={colorRow ? "flex justify-end" : "mt-2"}>
        <Button type="button" size="sm" variant="outline" aria-label={`Add custom usage for ${label}`} onClick={addRow}>
          <PlusCircle aria-hidden={true} className="mr-2 h-4 w-4" />Add custom usage
        </Button>
      </div>
      {rows.length > 0 && <div role="group" aria-label={`Usage rules for ${label}`} className="col-span-full mt-3 space-y-2">
        {rows.map((row, index) => {
          const name = `Usage ${index + 1} for ${label}`
          return (
            <div key={row.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
              <div className="flex items-center gap-1.5 whitespace-nowrap text-sm">
                <span className={row.kind === "dos" ? "font-semibold" : "text-muted-foreground"}>Do</span>
                <Switch aria-label={`Mark ${name} as Don't`} checked={row.kind === "donts"}
                  onCheckedChange={checked => updateRows(rows.map(item => item.id === row.id ? { ...item, kind: checked ? "donts" : "dos" } : item))} />
                <span className={row.kind === "donts" ? "font-semibold" : "text-muted-foreground"}>Don&apos;t</span>
              </div>
              <Input aria-label={name} placeholder="Describe this usage" className="min-w-0"
                autoFocus={focusId === row.id} value={row.text}
                onChange={event => updateRows(rows.map(item => item.id === row.id ? { ...item, text: event.target.value } : item))}
                onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing) event.preventDefault() }}
              />
              <Button type="button" size="sm" variant="ghost" aria-label={`Remove ${name}`} onClick={() => updateRows(rows.filter(item => item.id !== row.id))}>
                <Trash2 aria-hidden={true} className="h-4 w-4" />
              </Button>
            </div>
          )
        })}
      </div>}
    </>
  )
}