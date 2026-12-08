"use client"

import { useEffect, useState } from "react"
import { DueDateField } from "@/app/components/finance/DueDateField"
import { Checkbox } from "@/app/components/ui/checkbox"
import { Label } from "@/app/components/ui/label"
import { RelationSelect, type RelationSelectOption, type RelationSelectValue } from "@/app/components/ui/relation-select"
import { createClient } from "@/lib/supabase/client"

export type PayableDraft = { vendor: RelationSelectValue; dueDate: string }

export function ExpensePayableFields({ draft, onChange, disabled }: {
  draft: PayableDraft | null; onChange: (draft: PayableDraft | null) => void; disabled: boolean
}) {
  const [search, setSearch] = useState("")
  const [results, setResults] = useState<{ search: string; options: RelationSelectOption[]; message: string } | null>(null)
  const enabled = draft !== null
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    async function load() {
      try {
        let query = createClient().from("companies").select("id,name").order("name").order("id").limit(40)
        if (search.trim()) query = query.ilike("name", `%${search.trim().replace(/[\\%_]/g, "\\$&")}%`)
        const { data, error } = await query.abortSignal(controller.signal)
        if (controller.signal.aborted) return
        if (error) throw error
        setResults({ search, options: (data || []).map((row: { id: string; name: string }) => ({ id: row.id, label: row.name })), message: "No matching companies" })
      } catch {
        if (!controller.signal.aborted) setResults({ search, options: [], message: "Unable to load companies. Try searching again." })
      }
    }
    const timer = setTimeout(() => void load(), 200)
    return () => { clearTimeout(timer); controller.abort() }
  }, [enabled, search])

  return <fieldset disabled={disabled} className="grid gap-3 rounded-md border p-4">
    <div className="flex items-center gap-2">
      <Checkbox id="create-payable" checked={enabled} disabled={disabled} onCheckedChange={checked => {
        setSearch(""); setResults(null); onChange(checked === true ? { vendor: null, dueDate: "" } : null)
      }} />
      <Label htmlFor="create-payable">Record as payable</Label>
    </div>
    <p className="text-sm text-muted-foreground">Select this only if you still owe the supplier the full amount and have not already entered a vendor bill.</p>
    {draft && <>
      <RelationSelect label="Supplier company (required)" placeholder="Search companies" options={results?.search === search ? results.options : []}
        value={draft.vendor} onValueChange={vendor => onChange({ ...draft, vendor })} onSearchChange={setSearch}
        allowCreate={false} filterOptions={false} openOnFocus disabled={disabled} emptyMessage={results?.search === search ? results.message : "Loading companies…"} />
      <DueDateField id="expense-payable-due" value={draft.dueDate} onChange={dueDate => onChange({ ...draft, dueDate })} disabled={disabled} />
      <p className="text-xs text-muted-foreground">After saving, record payments from the expense details. Payable expenses cannot be edited or deleted.</p>
    </>}
  </fieldset>
}