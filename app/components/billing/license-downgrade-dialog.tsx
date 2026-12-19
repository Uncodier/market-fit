"use client"

import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle } from "../ui/alert-dialog"
import { CheckoutHeader } from './checkout-receipt'
import { Button } from "../ui/button"
import { getMemberLimit, licensePlanLabel, type LicensePlan } from "@/lib/license-entitlements"
import { useLocalization } from "@/app/context/LocalizationContext"

export function LicenseDowngradeDialog({ plan, onClose, onConfirm, busy }: {
  plan: LicensePlan | null
  onClose: () => void
  onConfirm: () => void
  busy: boolean
}) {
  const { t } = useLocalization()
  const limit = plan ? getMemberLimit(plan) : null
  const planKey = plan === 'commission' || !plan ? 'erp' : plan
  const planLabel = t(`billing.plan.${planKey}.title`) || licensePlanLabel(plan)
  return <AlertDialog open={!!plan} onOpenChange={open => { if (!open && !busy) onClose() }}>
    <AlertDialogContent busy={busy} className="gap-0 overflow-x-hidden p-0 sm:rounded-[22px]">
      <CheckoutHeader state="review" status={planLabel}
        title={<AlertDialogTitle className="text-2xl text-white">{t('billing.downgrade.reviewTitle') || 'Review license change'}</AlertDialogTitle>} />
      <AlertDialogDescription className="p-6 leading-relaxed">
          {t('billing.downgrade.licenseDescription', { plan: planLabel, limit: limit ?? ">10" }) || `${planLabel} includes ${limit ?? ">10"} team members. After the plan change takes effect, the earliest added members and connections remain available within the new allowances. Later additions are suspended, not deleted. Upgrading restores license-suspended resources. Paid downgrades are scheduled at the end of your current billing period; your current plan stays active until then. Nothing is disconnected during review.`}
      </AlertDialogDescription>
      <AlertDialogFooter className="border-t bg-muted/30 px-5 py-3">
        <AlertDialogCancel disabled={busy}>{t('billing.actions.keepPlan') || "Keep current plan"}</AlertDialogCancel>
        <Button type="button" disabled={busy} onClick={onConfirm}>{t('billing.downgrade.confirm') || "Confirm downgrade"}</Button>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
}