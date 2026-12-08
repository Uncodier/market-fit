"use client"

import { useRef, useState, type FormEvent } from "react"
import { toast } from "sonner"
import { Button } from "@/app/components/ui/button"
import { Input } from "@/app/components/ui/input"
import { Label } from "@/app/components/ui/label"
import { formatCurrency } from "@/app/lib/formatters"
import { formatDueDate } from "@/lib/finance/due-date"
import { settleExpensePayable } from "../payable-actions"
import { notifyPayablesChanged, usePayablePermission } from "./payable-workflow"
import type { ExpensePayable } from "./expense-detail"

export function ExpenseSettlement({ siteId, transactionId, payable, onRecorded }: {
  siteId: string; transactionId: string; payable: ExpensePayable; onRecorded: () => void
}) {
  const due = Number(payable.amount_due)
  const canPay = usePayablePermission(siteId, "update")
  const [amount, setAmount] = useState(String(due))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const locked = useRef(false)
  const request = useRef<{ id: string; amount: number } | null>(null)

  async function record(event: FormEvent) {
    event.preventDefault()
    if (locked.current || !canPay || due <= 0) return
    const value = Number(amount)
    if (!/^\d+(\.\d{1,2})?$/.test(amount) || !Number.isFinite(value) || value <= 0 || value > due) {
      setError("Enter a positive amount with at most two decimal places, up to the remaining balance.")
      return
    }
    locked.current = true
    setBusy(true)
    setError("")
    try {
      if (request.current?.amount !== value) request.current = { id: crypto.randomUUID(), amount: value }
      const result = await settleExpensePayable({ siteId, transactionId, amount: value, requestId: request.current.id })
      if (result.error) {
        setError(result.error)
      } else {
        if (result.warning) toast.warning(result.warning)
        else toast.success("Payment recorded.")
        notifyPayablesChanged(siteId)
        onRecorded()
        return // The parent reloads the authoritative balance before enabling another payment.
      }
    } catch {
      setError("Could not confirm the payment. Retry the same amount or refresh to check the balance.")
    }
    locked.current = false
    setBusy(false)
  }

  return <section aria-label="Expense payable" className="mb-6 grid gap-4 rounded-lg border bg-card p-6">
    <h2 className="text-lg font-semibold">{due === 0 ? "Payable expense · Paid" : "Payable expense"}</h2>
    <dl className="grid grid-cols-2 gap-4 text-sm">
      <div><dt className="text-muted-foreground">Supplier</dt><dd>{payable.vendor?.name || "Supplier unavailable"}</dd></div>
      <div><dt className="text-muted-foreground">Due date</dt><dd>{formatDueDate(payable.due_date)}</dd></div>
      <div><dt className="text-muted-foreground">Original amount ({payable.currency})</dt><dd>{formatCurrency(payable.amount, payable.currency)}</dd></div>
      <div><dt className="text-muted-foreground">Remaining balance ({payable.currency})</dt><dd>{formatCurrency(due, payable.currency)}</dd></div>
    </dl>
    {canPay && due > 0 && <form onSubmit={record} className="grid gap-2 border-t pt-4">
      <Label htmlFor="expense-payment">Payment amount ({payable.currency})</Label>
      <div className="flex flex-wrap gap-2">
        <Input className="w-40" id="expense-payment" type="number" min="0.01" max={due} step="0.01"
          required value={amount} disabled={busy} onChange={event => { setAmount(event.target.value); setError("") }} />
        <Button type="submit" disabled={busy} data-permission="update">{busy ? "Recording…" : "Record payment"}</Button>
      </div>
      <p className="text-xs text-muted-foreground">Record a payment already made. This does not send money.</p>
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
    </form>}
  </section>
}