"use client"

import { CommerceProductGrid } from "@/app/components/commerce/CommerceProductGrid"
import { PromoListingCard } from "@/app/components/commerce/PromoListingCard"
import { useLocalization } from "@/app/context/LocalizationContext"
import { EmptyCard } from "@/app/components/ui/empty-card"
import { Tag } from "@/app/components/ui/icons"
import type { StorefrontPromoCard } from "@/app/promotions/promotion-merchandising"

export function MarketplaceDiscountsFeed({
  discountsFeed,
  compactMobile,
}: {
  discountsFeed: StorefrontPromoCard[]
  compactMobile: boolean
}) {
  const { t } = useLocalization()

  if (discountsFeed.length === 0) {
    return (
      <EmptyCard icon={<Tag />} title={t("marketplace.discounts.empty") || "No discounts right now"}
        description={t("marketplace.discounts.emptyDesc") || "Check back later for marketplace promotions."} />
    )
  }

  return (
    <CommerceProductGrid
      totalCount={discountsFeed.length}
      maxCols={3}
      skeletonCount={6}
    >
      {discountsFeed.map((promo) => (
        <PromoListingCard
          key={promo.id}
          promo={promo}
          href={`/marketplace/promo/${promo.id}`}
          compactMobile={compactMobile}
          surface="marketplace"
        />
      ))}
    </CommerceProductGrid>
  )
}
