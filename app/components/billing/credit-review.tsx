"use client"

import type { ReactNode } from 'react'
import { Button } from "../ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogBody,
  DialogTitle,
} from "../ui/dialog"
import { Shield, Check, Lock } from "../ui/icons"
import { CheckoutHeader } from './checkout-receipt'

export interface PurchaseCreditsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  credits: number
  price: number
  pricePerCredit: number
  discount?: string
}

export function CreditReview({ open, onOpenChange, credits, price, pricePerCredit, discount, isSubmitting, handleSubmit, paymentMethod, t }:
  PurchaseCreditsDialogProps & {
    isSubmitting: boolean
    handleSubmit: () => void
    paymentMethod: ReactNode
    t: (key: string) => string
  }) {
  return <Dialog open={open} onOpenChange={(val) => !isSubmitting && onOpenChange(val)}>
    <DialogContent flush busy={isSubmitting} className="sm:max-w-[540px] sm:rounded-[22px] [&_[data-slot=dialog-close]]:text-white">
      <CheckoutHeader state="review" status={t('billing.checkout.title') || 'Confirm Purchase'}
        title={<DialogTitle className="text-2xl leading-tight text-white">{credits} {t('billing.checkout.credits') || 'Credits'}</DialogTitle>}
      />
      <DialogBody className="space-y-4 py-5">
        <DialogDescription>{t('billing.checkout.description') || 'Review your credit package and proceed to secure checkout.'}</DialogDescription>
        {/* Package Details */}
        <div className="bg-muted/30 rounded-lg p-4 border border-border/50 space-y-3">
          <div className="flex justify-between items-center">
            <span className="font-medium">{t('billing.checkout.credits') || 'Credits'}</span>
            <span className="font-bold">{credits}</span>
          </div>
          <div className="flex justify-between items-center text-sm">
            <span className="text-muted-foreground">{t('billing.checkout.pricePerCredit') || 'Price per credit'}</span>
            <span>${pricePerCredit.toFixed(2)}</span>
          </div>
          {discount && (
            <div className="flex justify-between items-center text-sm">
              <span className="text-muted-foreground">{t('billing.checkout.discount') || 'Discount'}</span>
              <span className="text-green-600 font-medium">{discount}</span>
            </div>
          )}
          <div className="border-t border-border pt-3 mt-3 flex justify-between items-center text-lg font-semibold">
            <span>{t('billing.checkout.total') || 'Total'}</span>
            <span>${price.toFixed(2)}</span>
          </div>
        </div>

        {/* Payment Method */}
        <div>
          <h4 className="font-medium mb-3 text-sm">{t('billing.checkout.paymentMethod') || 'Payment Method'}</h4>
          {paymentMethod}
        </div>

        {/* Security Features */}
        <div className="text-xs text-muted-foreground space-y-2 bg-primary/5 p-3 rounded-md border border-primary/10">
          <div className="flex items-center gap-2 font-medium text-primary mb-1">
            <Shield className="h-4 w-4" />
            <span>{t('billing.checkout.securePayment') || 'Secure Payment via Stripe'}</span>
          </div>
          <p className="flex items-center gap-1.5">
            <Check className="h-3 w-3 text-primary" />
            {t('billing.checkout.encryption') || 'Industry-leading encryption'}
          </p>
          <p className="flex items-center gap-1.5">
            <Check className="h-3 w-3 text-primary" />
            {t('billing.checkout.authentication') || '3D Secure authentication'}
          </p>
        </div>
      </DialogBody>
      <DialogFooter className="bg-muted/30">
        <Button
          variant="outline"
          onClick={() => onOpenChange(false)}
          disabled={isSubmitting}
          className="sm:w-auto"
        >
          {t('common.cancel') || 'Cancel'}
        </Button>
        <Button
          onClick={handleSubmit}
          disabled={isSubmitting}
          className="sm:w-auto"
        >
          {isSubmitting ? (
            <>
              <div className="h-4 w-4 mr-2 animate-pulse bg-muted/50 rounded" />
              {t('billing.checkout.processing') || 'Processing...'}
            </>
          ) : (
            <>
              <Lock className="h-4 w-4 mr-2" />
              {t('billing.checkout.confirm') || 'Continue to Payment'}
            </>
          )}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}
