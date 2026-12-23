"use client"

import React, { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { withDocumentEmailFeedback } from "@/app/documents/document-email-feedback"
import { DocumentEmailStatus } from "@/app/documents/DocumentEmailStatus"
import { useSite } from "@/app/context/SiteContext"
import { useLocalization } from "@/app/context/LocalizationContext"
import { StatusBar } from "../components/StatusBar"
import {
  getPurchaseById,
  deletePurchase,
  publishPurchase,
  unpublishPurchase,
  updatePurchase,
} from "@/app/purchases/actions"
import { Purchase } from "@/app/types"
import { ToolbarIconButton } from "@/app/components/ui/toolbar-icon-button"
import { ToolbarActionGroups, ToolbarActionGroup } from "@/app/components/ui/toolbar-action-groups"
import { StickyHeader } from "@/app/components/ui/sticky-header"
import { CreditCard, Package, Trash2, BookOpen, Undo, Pencil, Send, Link, Printer } from "@/app/components/ui/icons"
import {
  ensureBillPublicAccessToken,
  sendVendorBill,
} from "@/app/bills/send-actions"
import { buildPublicDocPath } from "@/app/documents/public-token"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/app/components/ui/alert-dialog"
import { PurchaseInvoice } from "../components/PurchaseInvoice"
import { RegisterPurchasePaymentDialog } from "../components/RegisterPurchasePaymentDialog"
import { CreatePurchaseDialog } from "../components/CreatePurchaseDialog"
import { Skeleton } from "@/app/components/ui/skeleton"
import { ReceivePurchaseStockDialog } from "../components/ReceivePurchaseStockDialog"
import { usePendingReceipt } from "../use-pending-receipt"
import { isDemoSiteId, isDemoModeActive } from "@/lib/demo-utils"

export default function BillDetailPage(props: { params: Promise<{ id: string }> }) {
  const unwrappedParams = React.use(props.params)
  const router = useRouter()
  const { currentSite } = useSite()
  const { t } = useLocalization()
  const [purchase, setPurchase] = useState<Purchase | null>(null)
  const { pending: pendingReceipt, actorId } = usePendingReceipt(currentSite?.id, purchase?.id)
  const [loading, setLoading] = useState(true)
  const [paymentOpen, setPaymentOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [receiveOpen, setReceiveOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [sending, setSending] = useState(false)
  const readOnly = isDemoSiteId(currentSite?.id) || isDemoModeActive()

  const load = async () => {
    if (!currentSite?.id || !unwrappedParams.id) return
    setLoading(true)
    setPurchase(null)
    try {
      const res = await getPurchaseById(currentSite.id, String(unwrappedParams.id))
      if (res.error || !res.purchase) {
        toast.error(res.error || (t("bills.error.notFound") || "Bill not found"))
        return
      }
      setPurchase(res.purchase)
      const event = new CustomEvent("breadcrumb:update", {
        detail: {
          title: res.purchase.title || (t("bills.detail.breadcrumb") || "Bill"),
          path: `/bills/${res.purchase.id}`,
          section: "bills",
        },
      })
      window.dispatchEvent(event)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [currentSite?.id, unwrappedParams.id])

  const onPublish = async () => {
    if (readOnly || !currentSite?.id || !purchase) return
    setBusy(true)
    try {
      const res = await publishPurchase(currentSite.id, purchase.id)
      if (res.error) toast.error(res.error)
      else {
        toast.success(t("bills.success.published") || "Bill published to journal")
        await load()
      }
    } finally {
      setBusy(false)
    }
  }

  const onUnpublish = async () => {
    if (readOnly || !currentSite?.id || !purchase) return
    setBusy(true)
    try {
      const res = await unpublishPurchase(currentSite.id, purchase.id)
      if (res.error) toast.error(res.error)
      else {
        toast.success(t("bills.success.unpublished") || "Bill unpublished")
        await load()
      }
    } finally {
      setBusy(false)
    }
  }

  const handleStatusChange = async (newStatus: string) => {
    if (readOnly || !currentSite?.id || !purchase) return
    try {
      const res = await updatePurchase({
        siteId: currentSite.id,
        id: purchase.id,
        status: newStatus as "draft" | "pending" | "completed" | "cancelled"
      })
      if (res.error) {
        toast.error(res.error)
      } else {
        const label = t(`bills.status.${newStatus}`) || newStatus
        toast.success(`${t("bills.detail.statusUpdated") || "Status updated to"} ${label}`)
        if (res.purchase) setPurchase(res.purchase)
      }
    } catch (error) {
      console.error("Error updating status:", error)
      toast.error(t("bills.detail.errorStatus") || "Error updating status")
    }
  }

  const onDelete = async () => {
    if (readOnly || !currentSite?.id || !purchase) return
    const res = await deletePurchase(currentSite.id, purchase.id)
    if (res.error) toast.error(res.error)
    else {
      toast.success(t("bills.success.deleted") || "Bill deleted")
      router.push("/bills")
    }
  }

  const handlePrint = () => {
    if (readOnly || !purchase) return
    window.open(`/bill-pdf/${purchase.id}`, "_blank")
  }

  const handleSend = async () => {
    if (readOnly || !purchase) return
    if (!purchase.vendorEmail) {
      toast.error(
        t("bills.detail.sendMissingEmail") ||
          "Add a vendor email before sending this bill"
      )
      return
    }
    setSending(true)
    try {
      await withDocumentEmailFeedback(sendVendorBill(purchase.id), t, purchase.id)
    } finally {
      setSending(false)
    }
  }

  const handleCopyVendorLink = async () => {
    if (readOnly || !purchase) return

    setSending(true)
    try {
      const tokenPromise = ensureBillPublicAccessToken(purchase.id)

      const textPromise = tokenPromise.then(tokenRes => {
        if (tokenRes.error || !tokenRes.token) {
          throw new Error(tokenRes.error || "Failed to create public link")
        }
        return `${window.location.origin}${buildPublicDocPath("vb", tokenRes.token)}`
      })

      if (typeof window.ClipboardItem !== "undefined" && navigator.clipboard.write) {
        const blobPromise = textPromise.then(text => new Blob([text], { type: "text/plain" }))
        try {
          await navigator.clipboard.write([
            new ClipboardItem({
              "text/plain": blobPromise
            })
          ])
          toast.success(t("bills.detail.linkCopied") || "Link copied to clipboard")
        } catch (err) {
          const text = await textPromise
          await navigator.clipboard.writeText(text)
          toast.success(t("bills.detail.linkCopied") || "Link copied to clipboard")
        }
      } else {
        const text = await textPromise
        await navigator.clipboard.writeText(text)
        toast.success(t("bills.detail.linkCopied") || "Link copied to clipboard")
      }

      const tokenRes = await tokenPromise
      if (tokenRes.token) {
        setPurchase({ ...purchase, publicAccessToken: tokenRes.token })
      }
    } catch (error: any) {
      toast.error(error.message || "Failed to create or copy public link")
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="flex-1 p-0">
      <StickyHeader>
        <div className="flex flex-col w-full">
          <div className="px-4 md:px-16 flex items-center justify-between h-[50px]">
            <ToolbarActionGroups>
              <ToolbarActionGroup label="Bill editing">
                <ToolbarIconButton
                  variant="ghost"
                  label={t("common.edit") || "Edit"}
                  onClick={() => setEditOpen(true)}
                  disabled={busy || readOnly}
                  className="flex items-center gap-1"
                >
                  <Pencil className="h-4 w-4" />
                </ToolbarIconButton>

              </ToolbarActionGroup>
              <ToolbarActionGroup label="Bill delivery">

                <ToolbarIconButton
                  variant="ghost"
                  label={t("common.print") || "Print"}
                  onClick={handlePrint}
                  disabled={busy || readOnly}
                  className="flex items-center gap-1"
                >
                  <Printer className="h-4 w-4" />
                </ToolbarIconButton>

                {purchase && purchase.status !== "cancelled" && (
                  <>
                    <ToolbarIconButton
                      variant="ghost"
                      label={purchase.lastEmailedAt
                        ? t("bills.detail.resendEmail") || "Resend"
                        : t("bills.detail.sendEmail") || "Send"}
                      onClick={handleSend}
                      disabled={busy || sending || readOnly}
                      className="flex items-center gap-1"
                    >
                      <Send className="h-4 w-4" />
                    </ToolbarIconButton>
                  </>
                )}
                {purchase && (
                  <>
                    <ToolbarIconButton
                      variant="ghost"
                      label={t("bills.detail.vendorLink") || "Vendor Link"}
                      onClick={handleCopyVendorLink}
                      disabled={busy || sending || readOnly}
                      className="flex items-center gap-1"
                    >
                      <Link className="h-4 w-4" />
                    </ToolbarIconButton>
                  </>
                )}

              </ToolbarActionGroup>
              <ToolbarActionGroup label="Inventory receipt">
                {purchase && (!purchase.stockReceived || pendingReceipt) && (
                  <>
                    <ToolbarIconButton
                      variant="ghost"
                      label={pendingReceipt ? "Retry saved receipt" : t("bills.action.receive") || "Receive stock"}
                      onClick={() => setReceiveOpen(true)}
                      disabled={busy || readOnly}
                      className="flex items-center gap-1"
                    >
                      <Package className="h-4 w-4" />
                    </ToolbarIconButton>
                  </>
                )}

              </ToolbarActionGroup>
              <ToolbarActionGroup label="Bill accounting">
                {purchase && purchase.amountDue > 0 && purchase.status !== "cancelled" && (
                  <ToolbarIconButton
                    label={t("bills.action.pay") || "Register payment"}
                    onClick={() => setPaymentOpen(true)}
                    disabled={busy || readOnly}
                    className="text-green-600 hover:bg-green-50 hover:text-green-700"
                  >
                    <CreditCard className="h-4 w-4" />
                  </ToolbarIconButton>
                )}
                {purchase && (
                  purchase.accountingState !== "posted" ? (
                    <ToolbarIconButton
                      variant="ghost"
                      label={t("bills.action.publish") || "Publish"}
                      onClick={onPublish}
                      disabled={busy || readOnly}
                      className="flex items-center gap-1 text-primary hover:bg-primary/10"
                    >
                      <BookOpen className="h-4 w-4" />
                    </ToolbarIconButton>
                  ) : (
                    <ToolbarIconButton
                      variant="ghost"
                      label={t("bills.action.unpublish") || "Unpublish"}
                      onClick={onUnpublish}
                      disabled={busy || readOnly}
                      className="flex items-center gap-1 text-orange-600 hover:bg-orange-50"
                    >
                      <Undo className="h-4 w-4" />
                    </ToolbarIconButton>
                  )
                )}

              </ToolbarActionGroup>
              <ToolbarActionGroup label="Bill deletion">
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <ToolbarIconButton
                      variant="ghost"
                      label={t("common.delete") || "Delete"}
                      disabled={busy || readOnly}
                      className="flex items-center gap-1 text-destructive hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2 className="h-4 w-4" />
                    </ToolbarIconButton>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>{t("bills.confirmDelete") || "Delete this bill?"}</AlertDialogTitle>
                      <AlertDialogDescription>
                        {t("bills.confirmDeleteDesc") || "This will remove the bill and its journal entry."}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>{t("common.cancel") || "Cancel"}</AlertDialogCancel>
                      <AlertDialogAction className="!bg-destructive hover:!bg-destructive/90 !text-destructive-foreground" onClick={onDelete}>{t("common.delete") || "Delete"}</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </ToolbarActionGroup>
            </ToolbarActionGroups>

            <div className="flex items-center justify-end">
              {purchase && (
                <StatusBar
                  currentStatus={purchase.status}
                  onStatusChange={handleStatusChange}
                  disabled={readOnly}
                />
              )}
            </div>
          </div>
        </div>
      </StickyHeader>
      {purchase && !readOnly && <DocumentEmailStatus kind="bills" documentId={purchase.id} />}

      <div className="px-4 md:px-16 py-8 bg-muted/50 dark:bg-background min-h-screen">
        {loading ? (
          <div className="space-y-4 max-w-[800px] mx-auto">
            <Skeleton className="h-40 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        ) : !purchase ? (
          <div className="max-w-[800px] mx-auto" role="alert">
            {t("bills.error.notFound") || "Bill not found"}
          </div>
        ) : (
          <div className="max-w-[800px] mx-auto">
            <div className="relative">
              <PurchaseInvoice
                purchase={purchase}
                siteName={currentSite?.name || "Site"}
              />
              <div className="absolute inset-0 rounded-lg shadow-xl -z-10 transform translate-y-1 bg-card/50 dark:bg-card/10 opacity-50 dark:border dark:border-border/30"></div>
              <div className="absolute inset-0 rounded-lg shadow-md -z-20 transform translate-y-2 bg-card/30 dark:bg-card/5 opacity-30 dark:border dark:border-border/20"></div>
            </div>
          </div>
        )}
      </div>

      {!readOnly && <RegisterPurchasePaymentDialog
        purchase={purchase}
        open={paymentOpen}
        onOpenChange={setPaymentOpen}
        onSuccess={load}
      />}

      {!readOnly && purchase && currentSite?.id && <ReceivePurchaseStockDialog
        key={`${actorId}-${currentSite.id}-${purchase.id}`}
        siteId={currentSite.id}
        purchase={purchase}
        open={receiveOpen}
        onOpenChange={setReceiveOpen}
        onSuccess={load}
      />}

      {!readOnly && <CreatePurchaseDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        purchaseToEdit={purchase}
        onSuccess={() => load()}
      />}
    </div>
  )
}
