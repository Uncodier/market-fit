"use client"

import { detailViewHref } from "@/lib/navigation/detail-view-navigation"
import React, { useState } from "react"
import { useRouter } from "next/navigation"
import { Subscription } from "@/app/types"
import { Button } from "@/app/components/ui/button"
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/app/components/ui/dropdown-menu"
import { MoreHorizontal, Play, Pause, Ban, Repeat, Trash2, CreditCard, Receipt } from "@/app/components/ui/icons"
import { updateSubscriptionStatus } from "../actions"
import { deleteSubscription } from "../delete-subscription"
import { toast } from "sonner"
import { format } from "date-fns"
import { DueDateSummary } from "@/app/components/finance/DueDateSummary"
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/app/components/ui/table"
import { EmptyCard } from "@/app/components/ui/empty-card"
import { collectionEmptyCopy } from "@/app/components/commerce/collection-empty-copy"
import { Skeleton } from "@/app/components/ui/skeleton"
import { useLocalization } from "@/app/context/LocalizationContext"
import { useOptionalPermissions } from "@/app/context/PermissionContext"
import { cn } from "@/lib/utils"
import { formatCurrency } from "@/app/lib/formatters"
import { getSubscriptionCurrency } from "../currency"
import { invoiceBalances, type SubscriptionListItem } from "../invoice-summary"
import { RegisterSubscriptionPaymentDialog } from "./RegisterSubscriptionPaymentDialog"
import { GeneratePeriodInvoiceDialog } from "./GeneratePeriodInvoiceDialog"
import { getSubscriptionBillingDate } from "../billing-period"
import {
  DocumentListHead,
  DocumentListRow,
  EntityCell,
  MoneyCell,
  StatusDot,
  documentListShellClassName,
} from "@/app/components/documents/document-list"

function subscriptionAccent(status: Subscription["status"]): "due" | "cancelled" | "none" {
  if (status === "cancelled" || status === "expired") return "cancelled"
  if (status === "paused") return "due"
  return "none"
}

function formatDate(value?: string | null) {
  if (!value) return null
  const date = new Date(value)
  if (isNaN(date.getTime())) return null
  return format(date, "MMM d, yyyy")
}

interface SubscriptionsListProps {
  subscriptions: SubscriptionListItem[]
  siteId: string
  onUpdate: () => void
  readOnly?: boolean
  hasUnfilteredSubscriptions?: boolean
}

export function SubscriptionsList({ subscriptions, siteId, onUpdate, readOnly = false, hasUnfilteredSubscriptions }: SubscriptionsListProps) {
  const { t, locale } = useLocalization()
  const permissions = useOptionalPermissions()
  const router = useRouter()
  const [updating, setUpdating] = useState<string | null>(null)
  const [subscriptionToDelete, setSubscriptionToDelete] = useState<Subscription | null>(null)
  const [subscriptionToPay, setSubscriptionToPay] = useState<SubscriptionListItem | null>(null)
  const [subscriptionToInvoice, setSubscriptionToInvoice] = useState<SubscriptionListItem | null>(null)
  const pageTotals = new Map<string, number>()
  for (const sub of subscriptions) {
    const currency = getSubscriptionCurrency(sub)
    pageTotals.set(currency, (pageTotals.get(currency) || 0) + (Number(sub.amount) || 0))
  }
  const pendingInvoices = subscriptions.flatMap((sub) => sub.pendingInvoices || [])

  const handleStatusChange = async (id: string, status: Subscription["status"]) => {
    setUpdating(id)
    const { error } = await updateSubscriptionStatus(siteId, id, status)
    if (error) {
      toast.error(error)
    } else {
      toast.success(t("subscriptions.updated") || "Subscription updated")
      onUpdate()
    }
    setUpdating(null)
  }

  const handleDelete = async () => {
    if (!subscriptionToDelete) return

    setUpdating(subscriptionToDelete.id)
    try {
      const result = await deleteSubscription(siteId, subscriptionToDelete.id)
      if (result.error) throw new Error(result.error)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to delete subscription")
      throw error
    } finally {
      setUpdating(null)
    }

    toast.success("Subscription deleted")
    onUpdate()
  }

  if (subscriptions.length === 0) {
    const copy = collectionEmptyCopy(locale)
    return (
      <EmptyCard fill
        icon={<Repeat size={24} className="text-muted-foreground" />}
        title={hasUnfilteredSubscriptions ? copy.subscriptionsNoMatches : t("subscriptions.empty.title") || "No subscriptions found"}
        description={
          hasUnfilteredSubscriptions ? copy.tryFilters : t("subscriptions.empty.description") ||
          "When customers purchase recurring plans, they will appear here."
        }
      />
    )
  }

  return (
    <div className={documentListShellClassName()}>
      <Table className="min-w-[920px]">
        <TableHeader className="sticky top-0 z-10 bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80">
          <TableRow className="hover:bg-transparent">
            <DocumentListHead className="w-[28%]">{t("subscriptions.table.customer") || "Customer"}</DocumentListHead>
            <DocumentListHead className="w-[12%]">{t("subscriptions.table.status") || "Status"}</DocumentListHead>
            <DocumentListHead className="w-[17%]">{t("subscriptions.table.nextBilling") || "Next billing"}</DocumentListHead>
            <DocumentListHead className="w-[17%]" align="right">Pending invoices</DocumentListHead>
            <DocumentListHead className="w-[17%]" align="right">{t("subscriptions.table.amount") || "Amount"}</DocumentListHead>
            <DocumentListHead className="w-[9%]" align="right">{t("subscriptions.table.actions") || "Actions"}</DocumentListHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {subscriptions.map((sub) => {
            const customer = sub.lead?.name || t("subscriptions.table.unknownCustomer") || "Unknown Customer"
            const plan = sub.catalog_item?.name || t("subscriptions.table.unknownPlan") || "Unknown Plan"
            const statusLabel = t(`subscriptions.status.${sub.status}`) || sub.status
            const nextBilling = formatDate(sub.next_billing_date)
            const cancelled = sub.status === "cancelled" || sub.status === "expired"
            const amount = Number(sub.amount) || 0
            const outstanding = sub.pendingInvoices || []

            return (
              <DocumentListRow
                key={sub.id}
                accent={subscriptionAccent(sub.status)}
                onClick={() => router.push(detailViewHref(siteId, "/subscriptions", sub.id, subscriptions))}
              >
                <TableCell className="py-3.5">
                  <EntityCell
                    name={customer}
                    secondary={sub.lead?.email || null}
                    meta={plan}
                    secondaryMono={false}
                  />
                </TableCell>
                <TableCell className="py-3.5">
                  <StatusDot status={sub.status} label={statusLabel} />
                </TableCell>
                <TableCell className="py-3.5">
                  <div className="text-sm text-muted-foreground whitespace-nowrap">
                    {nextBilling || "—"}
                    <DueDateSummary value={sub.due_date} />
                  </div>
                  {sub.end_date && formatDate(sub.end_date) ? (
                    <div className="text-[11px] text-muted-foreground/80">
                      {t("subscriptions.table.ends") || "Ends"} {formatDate(sub.end_date)}
                    </div>
                  ) : null}
                </TableCell>
                <TableCell className="py-3.5 text-right">
                  <p className={cn("text-sm font-medium", outstanding.length > 0 ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>
                    {outstanding.length} {outstanding.length === 1 ? "invoice" : "invoices"}
                  </p>
                  {invoiceBalances(outstanding).map(({ currency, amount: balance }) => (
                    <p key={currency} className="whitespace-nowrap text-xs text-muted-foreground">
                      {formatCurrency(balance, currency)} due
                    </p>
                  ))}
                </TableCell>
                <TableCell className="py-3.5">
                  <MoneyCell
                    amountLabel={formatCurrency(amount, getSubscriptionCurrency(sub))}
                    dueLabel={sub.status === "paused" ? t("subscriptions.status.paused") || "Paused" : null}
                    paidLabel={
                      sub.status === "active"
                        ? t("subscriptions.table.perCycle") || "per cycle"
                        : null
                    }
                    cancelled={cancelled}
                  />
                </TableCell>
                <TableCell className="py-3.5 text-right" onClick={(event) => event.stopPropagation()}>
                  {!readOnly && <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 opacity-100 md:opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
                        disabled={updating === sub.id}
                      >
                        <MoreHorizontal className="h-4 w-4" />
                        <span className="sr-only">{t("subscriptions.table.actions") || "Actions"}</span>
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        onSelect={() => setSubscriptionToInvoice(sub)}
                        disabled={sub.status !== "active" || !getSubscriptionBillingDate(sub.next_billing_date) || permissions?.can("insert") === false}
                      >
                        <Receipt className="h-4 w-4 mr-2" />
                        Generate period invoice
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={() => setSubscriptionToPay(sub)}
                        disabled={outstanding.length === 0 || permissions?.can("update") === false}
                      >
                        <CreditCard className="h-4 w-4 mr-2" />
                        Register payment
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      {sub.status !== "active" && (
                        <DropdownMenuItem onClick={() => handleStatusChange(sub.id, "active")}>
                          <Play className="h-4 w-4 mr-2" />
                          {t("subscriptions.table.activate") || "Activate"}
                        </DropdownMenuItem>
                      )}
                      {sub.status === "active" && (
                        <DropdownMenuItem onClick={() => handleStatusChange(sub.id, "paused")}>
                          <Pause className="h-4 w-4 mr-2" />
                          {t("subscriptions.table.pause") || "Pause"}
                        </DropdownMenuItem>
                      )}
                      {sub.status !== "cancelled" && (
                        <DropdownMenuItem
                          onClick={() => handleStatusChange(sub.id, "cancelled")}
                          className="text-red-600 focus:text-red-600"
                        >
                          <Ban className="h-4 w-4 mr-2" />
                          {t("subscriptions.table.cancel") || "Cancel"}
                        </DropdownMenuItem>
                      )}
                      {sub.status === "cancelled" && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onSelect={() => setSubscriptionToDelete(sub)}
                            disabled={permissions?.can("delete") === false}
                            className="text-destructive focus:text-destructive"
                          >
                            <Trash2 className="h-4 w-4 mr-2" />
                            Delete
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>}
                </TableCell>
              </DocumentListRow>
            )
          })}
        </TableBody>
        <tfoot>
          <tr className="bg-muted/30">
            <TableCell className="py-3 text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">
              {t("subscriptions.table.total") || "Total"}
            </TableCell>
            <TableCell colSpan={2} />
            <TableCell className="py-3 text-right">
              <p className="text-sm font-medium">{pendingInvoices.length} {pendingInvoices.length === 1 ? "invoice" : "invoices"}</p>
              {invoiceBalances(pendingInvoices).map(({ currency, amount }) => (
                <p key={currency} className="whitespace-nowrap text-xs text-muted-foreground">{formatCurrency(amount, currency)} due</p>
              ))}
            </TableCell>
            <TableCell className="py-3">
              {Array.from(pageTotals, ([currency, amount]) => <MoneyCell key={currency} amountLabel={formatCurrency(amount, currency)} />)}
            </TableCell>
            <TableCell />
          </tr>
        </tfoot>
      </Table>
      <div className="flex items-center justify-between border-t border-border/60 px-4 py-3">
        <p className="text-xs text-muted-foreground">
          <span className="font-medium text-foreground">{subscriptions.length}</span>
          {" "}
          {t("subscriptions.table.subscriptions") || "subscriptions"}
        </p>
      </div>
      <ConfirmDialog
        open={subscriptionToDelete !== null}
        onOpenChange={(open) => { if (!open) setSubscriptionToDelete(null) }}
        title="Delete subscription?"
        description={`Permanently delete ${subscriptionToDelete?.catalog_item?.name || "this subscription"}${subscriptionToDelete?.lead?.name ? ` for ${subscriptionToDelete.lead.name}` : ""}? Existing invoices and payments will be kept. This action cannot be undone.`}
        confirmLabel="Delete subscription"
        variant="destructive"
        dataPermission="delete"
        loading={subscriptionToDelete !== null && updating === subscriptionToDelete.id}
        onConfirm={handleDelete}
      />
      {subscriptionToPay ? (
        <RegisterSubscriptionPaymentDialog
          key={`${siteId}:${subscriptionToPay.id}`}
          subscription={subscriptionToPay}
          siteId={siteId}
          onClose={() => setSubscriptionToPay(null)}
          onSuccess={onUpdate}
        />
      ) : null}
      {subscriptionToInvoice ? (
        <GeneratePeriodInvoiceDialog
          key={`${siteId}:${subscriptionToInvoice.id}`}
          subscription={{ ...subscriptionToInvoice, site_id: siteId }}
          currency={getSubscriptionCurrency(subscriptionToInvoice)}
          open
          onOpenChange={(open) => { if (!open) setSubscriptionToInvoice(null) }}
          onSuccess={onUpdate}
        />
      ) : null}
    </div>
  )
}

export function SubscriptionsListSkeleton() {
  return (
    <div className={documentListShellClassName()}>
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            {Array.from({ length: 6 }).map((_, index) => (
              <DocumentListHead key={index} align={index >= 3 ? "right" : "left"}>
                <Skeleton className={cn("h-3 w-16", index >= 3 && "ml-auto")} />
              </DocumentListHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {Array.from({ length: 6 }).map((_, index) => (
            <TableRow key={index} className="hover:bg-transparent">
              <TableCell className="py-3.5">
                <div className="flex items-center gap-3">
                  <Skeleton className="h-9 w-9 rounded-full" />
                  <div className="space-y-1.5">
                    <Skeleton className="h-4 w-36" />
                    <Skeleton className="h-3 w-24" />
                  </div>
                </div>
              </TableCell>
              <TableCell className="py-3.5"><Skeleton className="h-4 w-16" /></TableCell>
              <TableCell className="py-3.5"><Skeleton className="h-4 w-24" /></TableCell>
              <TableCell className="py-3.5"><Skeleton className="ml-auto h-4 w-20" /></TableCell>
              <TableCell className="py-3.5">
                <div className="flex flex-col items-end gap-1.5">
                  <Skeleton className="h-5 w-16" />
                  <Skeleton className="h-3 w-14" />
                </div>
              </TableCell>
              <TableCell className="py-3.5"><Skeleton className="ml-auto h-8 w-8 rounded-md" /></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
