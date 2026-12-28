"use client"

import { useState, useEffect } from "react"
import { BillingForm } from "../components/billing/billing-form"
import { RedeemPurchasedLicenseCard } from '../components/billing/redeem-purchased-license-card'
import { StartupTrialCard } from "../components/billing/startup-trial-card"
import { EmergencyWorkspaceAccess } from "../components/billing/emergency-workspace-access"
import { PaymentHistory } from "../components/billing/payment-history"
import { OutstandingInvoices } from "../components/billing/outstanding-invoices"
import { CreditUsageHistory } from "../components/billing/credit-usage-history"
import { BillingPageSkeleton } from "../components/billing/billing-skeleton"
import { useSite } from "../context/SiteContext"
import { StickyHeader } from "../components/ui/sticky-header"
import { useRouter, useSearchParams } from "next/navigation"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/app/components/ui/tabs"
import { QuickNav, type QuickNavSection } from "@/app/components/ui/quick-nav"
import { useLocalization } from "@/app/context/LocalizationContext"
import { BillingInitialization } from "./billing-initialization"
import { AttendanceCapacity } from "./attendance-capacity"
import { SiteSetupTracking } from "../create-site/site-setup-tracking"
import { useBillingTarget } from "./use-billing-target"
import { activeTemporaryWorkspaceLicense } from "@/lib/billing/startup-trial"

  // Section configurations for quick navigation
  const getBillingInfoSections = (t: (key: string) => string): QuickNavSection[] => [
    { id: "credits", title: t('billing.nav.credits') || "Credits" },
    { id: "auto-top-up", title: t('billing.topUp.title') || "Automatic credit top-up" },
    { id: "subscription-plan", title: t('billing.nav.plan') || "Subscription Plan" },
    { id: "addons", title: t('billing.attendance.addons') || "Add-ons" },
    { id: "payment-method", title: t('billing.nav.payment') || "Payment Method" },
    { id: "tax-id", title: t('billing.nav.tax') || "Tax ID" },
    { id: "billing-address", title: t('billing.nav.address') || "Billing Address" },
  ]

  const getPaymentHistorySections = (t: (key: string) => string): QuickNavSection[] => [
    { id: "payment-history", title: t('billing.nav.history') || "Payment History" },
  ]

  const getCreditHistorySections = (t: (key: string) => string): QuickNavSection[] => [
    { id: "credit-history", title: t('billing.nav.creditHistory') || "Credit Usage History" },
  ]

export default function BillingPage() {
  const { t } = useLocalization()
  const { currentSite, isLoading, requestScope, refreshSiteBilling } = useSite()
  const router = useRouter()
  const target = useBillingTarget()
  const searchParams = useSearchParams()
  const [selectedTab, setActiveTab] = useState<string | null>(null)
  const requestedTab = searchParams?.get("tab")
  const activeTab = selectedTab ?? (requestedTab === "payment_history" || requestedTab === "credit_history" ? requestedTab : "billing_info")

  // Update URL when tab changes
  const handleTabChange = (value: string) => {
    setActiveTab(value)
    // Update URL without adding to history (prevents breadcrumb generation)
    const url = new URL(window.location.href)
    if (value === 'billing_info') {
      url.searchParams.delete('tab')
    } else {
      url.searchParams.set('tab', value)
    }
    window.history.replaceState({}, '', url.toString())
  }

  // Get current sections based on active tab
  const getCurrentSections = (): QuickNavSection[] => {
    switch (activeTab) {
      case "billing_info":
        return getBillingInfoSections(t)
      case "payment_history":
        return getPaymentHistorySections(t)
      case "credit_history":
        return getCreditHistorySections(t)
      default:
        return []
    }
  }

  // Redirect to dashboard if no site is selected
  useEffect(() => {
    if (!isLoading && !currentSite && !target.requestedId && !target.pending) {
      router.push('/dashboard')
    }
  }, [currentSite, isLoading, router, target.requestedId, target.pending])

  if (target.error) {
    return <div className="p-8" role="alert">{target.error}</div>
  }

  if (isLoading || target.pending) {
    return <BillingPageSkeleton activeTab={activeTab} />
  }

  if (!currentSite) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <p className="text-gray-500">{t('billing.noSite') || 'No site selected'}</p>
      </div>
    )
  }

  const billing = currentSite.billing
  const recoveryScope = requestScope && requestScope.siteId === currentSite.id &&
    currentSite.billing_read_status !== "unavailable" && billing?.stripe_customer_id && billing.auto_renew === false
    ? JSON.stringify([requestScope.actorId, billing.stripe_customer_id, billing.paid_subscription_invoice_id])
    : undefined
  const primaryOwner = requestScope?.siteId === currentSite.id && requestScope.actorId === currentSite.user_id
    ? requestScope.actorId : null

  return (
    <div className="min-w-0 flex-1 [&_[id]]:scroll-mt-[calc(var(--topbar-height,64px)+87px)]">
      <StickyHeader className="[&>div]:px-0">
          <div className="mx-auto flex w-full max-w-[1200px] items-center overflow-x-auto px-4 md:px-8">
          <Tabs value={activeTab} onValueChange={handleTabChange} className="w-auto shrink-0">
            <TabsList className="h-8 p-0.5 bg-muted/30 rounded-full">
              <TabsTrigger value="billing_info" className="text-xs rounded-full px-4 whitespace-nowrap">{t('billing.tabs.info') || 'Billing Info'}</TabsTrigger>
              <TabsTrigger value="payment_history" className="text-xs rounded-full px-4 whitespace-nowrap">{t('billing.tabs.history') || 'Payment History'}</TabsTrigger>
              <TabsTrigger value="credit_history" className="text-xs rounded-full px-4 whitespace-nowrap">{t('billing.tabs.credits') || 'Credit Usage History'}</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </StickyHeader>
      <div className="py-8 pb-16">
        <div className="mx-auto flex max-w-[1200px] justify-center gap-8 px-4 md:px-8">
          <div className="min-w-0 flex-1 max-w-[880px]">
            <BillingInitialization key={currentSite.id} siteId={currentSite.id} hasBilling={!!currentSite.billing}
              billingReadFailed={currentSite.billing_read_status === 'unavailable'} />
            <SiteSetupTracking siteId={currentSite.id} />
            <Tabs value={activeTab} onValueChange={handleTabChange}>
              <TabsContent value="billing_info" className="mt-0 p-0">
                {currentSite.billing_read_status !== 'unavailable' && <OutstandingInvoices />}
                {!currentSite.id.startsWith('demo-') && <RedeemPurchasedLicenseCard />}
                <StartupTrialCard siteId={currentSite.id} recoveryScope={recoveryScope} />
                {primaryOwner && <EmergencyWorkspaceAccess
                  siteId={currentSite.id} actorId={primaryOwner} refreshBilling={refreshSiteBilling}
                  eligibleHint={currentSite.billing_read_status === "loaded" && billing?.subscription_status === "past_due" && billing.billing_interval === "month"}
                  temporaryAccessEndsAt={activeTemporaryWorkspaceLicense(billing?.temporary_workspace_license)?.ends_at}
                />}
                {currentSite.billing_read_status !== 'unavailable' ? <BillingForm
                  attendanceAddon={primaryOwner && !currentSite.id.startsWith('demo-') && (
                    <AttendanceCapacity key={`${primaryOwner}:${currentSite.id}`} siteId={currentSite.id} actorId={primaryOwner} />
                  )}
                  initialData={{
                    plan: currentSite.billing?.plan || "commission",
                    addons_count: currentSite.billing?.addons_count || 0,
                    card_name: currentSite.billing?.card_name,
                    card_expiry: currentSite.billing?.card_expiry,
                    card_address: currentSite.billing?.card_address,
                    card_city: currentSite.billing?.card_city,
                    card_postal_code: currentSite.billing?.card_postal_code,
                    card_country: currentSite.billing?.card_country,
                    tax_id: currentSite.billing?.tax_id,
                    billing_address: currentSite.billing?.billing_address,
                    billing_city: currentSite.billing?.billing_city,
                    billing_postal_code: currentSite.billing?.billing_postal_code,
                    billing_country: currentSite.billing?.billing_country,
                    auto_renew: currentSite.billing?.auto_renew === false ? false : true
                  }}
                /> : <p className="my-4 text-sm text-muted-foreground">{t('billing.errors.changesUnavailable') || 'Subscription changes are unavailable until billing information is loaded.'}</p>}
              </TabsContent>
              
              <TabsContent value="payment_history" className="mt-0 p-0">
                <PaymentHistory />
              </TabsContent>
              
              <TabsContent value="credit_history" className="mt-0 p-0">
                <CreditUsageHistory />
              </TabsContent>
            </Tabs>
          </div>
          <QuickNav sections={getCurrentSections()} />
        </div>
      </div>
    </div>
  )
} 