"use client"

import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogTitle } from "../ui/alert-dialog"
import { CheckoutHeader } from './checkout-receipt'
import { licensePlanLabel, type LicensePlan } from '@/lib/license-entitlements'
import { Button } from "../ui/button"
import { useLocalization } from "@/app/context/LocalizationContext"

export function UpgradeConfirmationDialog({ open, plan, onClose, onConfirm, busy }: {
  open: boolean
  plan?: LicensePlan | null
  onClose: () => void
  onConfirm: () => void
  busy: boolean
}) {
  const { t } = useLocalization()
  return <AlertDialog open={open} onOpenChange={value => { if (!value && !busy) onClose() }}>
    <AlertDialogContent busy={busy} className="gap-0 overflow-x-hidden p-0 sm:rounded-[22px]">
      <CheckoutHeader state="review" status={plan ? licensePlanLabel(plan) : t('billing.plan.title') || 'Subscription Plan'}
        title={<AlertDialogTitle className="text-2xl text-white">{t('billing.upgrade.confirmTitle') || 'Confirm immediate upgrade'}</AlertDialogTitle>} />
      <AlertDialogDescription className="p-6 leading-relaxed">
          {t('billing.upgrade.description') || "Stripe will charge the new billing period now and apply a proportional credit for unused time on your current plan. Your billing renewal date will reset to today. Your new plan becomes available only after payment is confirmed. If payment requires further action, your current plan remains active until it succeeds."}
      </AlertDialogDescription>
      <AlertDialogFooter className="border-t bg-muted/30 px-5 py-3">
        <AlertDialogCancel disabled={busy}>{t('billing.actions.keepPlan') || "Keep current plan"}</AlertDialogCancel>
        <Button type="button" disabled={busy} onClick={onConfirm}>{t('billing.upgrade.confirmPay') || "Confirm and pay"}</Button>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
}