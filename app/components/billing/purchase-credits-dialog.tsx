"use client"

import { useState } from "react"
import { CreditReview, type PurchaseCreditsDialogProps } from './credit-review'
import { toast } from "sonner"
import { useAuth } from "@/app/hooks/use-auth"
import { useSite } from "@/app/context/SiteContext"
import { useLocalization } from "@/app/context/LocalizationContext"
import { StripePaymentMethod } from "./stripe-payment-method"

export function PurchaseCreditsDialog({
  open,
  onOpenChange,
  credits,
  price,
  pricePerCredit,
  discount
}: PurchaseCreditsDialogProps) {
  const { t, locale } = useLocalization()
  const { user } = useAuth()
  const { currentSite } = useSite()
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleSubmit = async () => {
    if (!user) {
      toast.error(t('billing.errors.notLoggedIn') || "You must be logged in to purchase credits")
      return
    }

    if (!currentSite) {
      toast.error(t('billing.errors.noSite') || "Please select a site first")
      return
    }

    if (!user.email) {
      toast.error(t('billing.errors.noEmail') || "User email is required for checkout")
      return
    }

    setIsSubmitting(true)
    try {
      const isSettingsOrigin = window.location.pathname.includes('/settings');
      const successPath = isSettingsOrigin 
        ? `/settings?tab=channels&credits=${credits}`
        : `/billing/success?credits=${credits}`;
      const cancelPath = isSettingsOrigin
        ? `/settings?tab=channels`
        : `/billing?tab=billing_info`;

      const response = await fetch('/api/stripe/checkout/credits', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          credits,
          amount: price,
          siteId: currentSite.id,
          userEmail: user.email,
          successUrl: `${window.location.origin}${successPath}`,
          cancelUrl: `${window.location.origin}${cancelPath}`,
        }),
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.error || `HTTP ${response.status}: ${response.statusText}`)
      }

      const { url, error } = await response.json()

      if (error) {
        throw new Error(error)
      }

      if (url) {
        window.location.href = url
      } else {
        throw new Error('No checkout URL received from server')
      }
    } catch (error) {
      console.error('Checkout error:', error)
      const message = error instanceof Error ? error.message : ''
      let errorMessage = t('billing.errors.checkoutFailed') || "Failed to start checkout. Please try again."
      
      if (message.includes('STRIPE_SECRET_KEY') || message.includes('Stripe')) {
        errorMessage = t('billing.errors.paymentServiceConfig') || "Payment service configuration error. Please contact support."
      } else if (message.includes('network') || message.includes('fetch')) {
        errorMessage = t('billing.errors.networkError') || "Network error. Please check your connection and try again."
      } else if ((!locale || locale === 'en') && message) {
        errorMessage = message
      }
      
      toast.error(errorMessage)
      setIsSubmitting(false)
    }
  }

  return <CreditReview open={open} onOpenChange={onOpenChange} credits={credits} price={price}
    pricePerCredit={pricePerCredit} discount={discount} isSubmitting={isSubmitting} handleSubmit={handleSubmit}
    paymentMethod={<StripePaymentMethod siteId={currentSite?.id} compact />} t={t} />
}
