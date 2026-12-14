"use client"

import Link from "next/link"
import { ArrowLeft, ShoppingCart } from "@/app/components/ui/icons"
import { Button } from "@/app/components/ui/button"
import { EmptyCard } from "@/app/components/ui/empty-card"
import { CommerceShellHeader } from "@/app/components/commerce/CommerceShellHeader"
import { useLocalization } from "@/app/context/LocalizationContext"

export function CheckoutLoadingState() {
  const { t } = useLocalization()
  return (
    <div role="status" className="min-h-screen bg-muted/30 flex items-center justify-center">
      {t("checkout.loading")}
    </div>
  )
}

export function CheckoutEmptyState({ returnTo }: { returnTo: string }) {
  const { t } = useLocalization()
  return (
    <div className="min-h-screen bg-muted/30 flex flex-col">
      <div className="h-4 w-full shrink-0" />
      <CommerceShellHeader
        brand={
          <Link href={returnTo} className="flex items-center text-muted-foreground hover:text-foreground">
            <ArrowLeft className="w-5 h-5 mr-2" />
            <span className="font-medium">{t("checkout.backToStore")}</span>
          </Link>
        }
        actions={<div />}
      />
      <div className="flex-1 flex items-center justify-center p-6">
        <EmptyCard icon={<ShoppingCart />} title={t("checkout.empty.title")} description={t("checkout.empty.description")}
          showShadow={false} actionButton={
            <Button asChild size="lg" className="rounded-xl">
              <Link href={returnTo}>{t("checkout.continueShopping")}</Link>
            </Button>
          } />
      </div>
    </div>
  )
}