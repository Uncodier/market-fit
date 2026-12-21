"use client"

import React, { useState } from "react"
import useSWR, { useSWRConfig } from "swr"
import { campaignFinancials, campaignRoi } from "@/app/campaigns/financials"
import { getCampaignSales } from "@/app/campaigns/actions/sales"
import { toast } from "sonner"
import { Button } from "@/app/components/ui/button"
import { getCampaignTransactions } from "@/app/campaigns/actions/transactions/read"
import { deleteExpense } from "@/app/transactions/actions"
import { CreateExpenseDialog } from "@/app/transactions/components/CreateExpenseDialog"
import type { Campaign } from "@/app/types"
import type { EditableExpense } from "@/app/transactions/components/expense-form"
import { useSite } from "@/app/context/SiteContext"
import { CampaignSales } from "./campaign-sales"
import { CampaignCostsTable } from "./campaign-costs-table"
import { formatCurrency } from "@/app/lib/formatters"
import { Plus } from "@/app/components/ui/icons"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/app/components/ui/alert-dialog"

interface FinancialDetailsProps {
  campaign: Campaign
}

function FinanceRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between py-2.5 border-b border-border/40 last:border-0">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-sm tabular-nums">{value}</span>
    </div>
  )
}

export function FinancialDetails({ campaign }: FinancialDetailsProps) {
  const [editingTransaction, setEditingTransaction] = useState<EditableExpense | null>(null)
  const [isExpenseDialogOpen, setIsExpenseDialogOpen] = useState(false)
  const [isDeletingTransaction, setIsDeletingTransaction] = useState(false)
  const [transactionToDelete, setTransactionToDelete] = useState<string | null>(null)
  const { currentSite } = useSite()

  const { mutate } = useSWRConfig()
  const { id, siteId } = campaign
  const { data, error, mutate: refresh } = useSWR(
    currentSite?.id === siteId ? ["campaign-movements", siteId, id] : null,
    async () => {
      const [expenses, sales] = await Promise.all([getCampaignTransactions(id, siteId), getCampaignSales(id, siteId)])
      if (!expenses.data || !sales.data) throw new Error("Unable to load campaign finances")
      return { transactions: expenses.data, sales: sales.data }
    },
    { keepPreviousData: false },
  )

  function reload() {
    void mutate(["campaigns", siteId, "financials"], undefined, { revalidate: true })
    void refresh()
  }

  const handleDeleteTransaction = async () => {
    if (!transactionToDelete) {
      toast.error("Expense ID is missing")
      return
    }
    try {
      const result = await deleteExpense(transactionToDelete, siteId)
      if (result.error) {
        toast.error(result.error)
        return
      }
      toast.success("Expense deleted successfully")
      setIsDeletingTransaction(false)
      setTransactionToDelete(null)
      reload()
    } catch (error) {
      console.error("Error deleting transaction:", error)
      toast.error("Failed to delete expense")
    }
  }

  if (error) return (
    <div role="alert" className="space-y-2">
      <p>Unable to load campaign finances.</p>
      <Button variant="outline" size="sm" onClick={() => void refresh()}>Retry</Button>
    </div>
  )
  if (!data || currentSite?.id !== siteId) return <p role="status">Loading campaign finances…</p>

  const { transactions, sales } = data
  const { budget, costs, revenue } = campaignFinancials(campaign, transactions, sales)
  const { currency } = budget
  const roi = campaignRoi(revenue.actual, costs.total)

  return (
    <div className="space-y-8">
      <section>
        <h3 className="text-sm font-medium mb-1">Summary</h3>
        <p className="text-xs text-muted-foreground">Totals include recorded expenses and completed sales in {currency} only.</p>
        <FinanceRow label="Budget" value={formatCurrency(budget.allocated, currency)} />
        <FinanceRow label="Spent" value={formatCurrency(costs.total, currency)} />
        <FinanceRow label="Remaining" value={formatCurrency(budget.remaining, currency)} />
        <FinanceRow label="Revenue" value={formatCurrency(revenue.actual, currency)} />
        <FinanceRow label="Projected revenue" value={formatCurrency(revenue.projected ?? 0, campaign.revenue?.currency || currency)} />
        <FinanceRow label="Estimated revenue" value={formatCurrency(revenue.estimated ?? 0, campaign.revenue?.currency || currency)} />
        <FinanceRow label="ROI" value={roi === null ? "—" : `${Math.round(roi)}%`} />
      </section>

      <section>
        <div className="flex items-center justify-between mb-1">
          <h3 className="text-sm font-medium">Costs</h3>
          <Button
            variant="ghost"
            size="sm"
            className="h-8"
            onClick={() => {
              setEditingTransaction({ campaignId: campaign.id, currency })
              setIsExpenseDialogOpen(true)
            }}
          >
            <Plus className="h-3.5 w-3.5 mr-1.5" />
            Add Expense
          </Button>
        </div>
        <CampaignCostsTable
          transactions={transactions}
          currency={currency}
          total={costs.total}
          onEdit={(transaction) => {
            setEditingTransaction(transaction)
            setIsExpenseDialogOpen(true)
          }}
          onDelete={(id) => {
            setTransactionToDelete(id)
            setIsDeletingTransaction(true)
          }}
        />
      </section>

      <CampaignSales campaign={campaign} sales={sales} revenue={revenue.actual} onChange={reload} />

      {currentSite?.id && (
        <CreateExpenseDialog
          siteId={currentSite.id}
          open={isExpenseDialogOpen}
          onOpenChange={setIsExpenseDialogOpen}
          onSuccess={reload}
          expenseToEdit={editingTransaction}
        />
      )}

      <AlertDialog open={isDeletingTransaction} onOpenChange={setIsDeletingTransaction}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Expense</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete this expense? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setTransactionToDelete(null)}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void handleDeleteTransaction()}
              className="!bg-destructive hover:!bg-destructive/90 !text-destructive-foreground"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
