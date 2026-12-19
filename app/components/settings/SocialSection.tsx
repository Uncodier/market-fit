"use client"

import { useLocalization } from "@/app/context/LocalizationContext"

import { useCallback, useEffect, useState } from "react"
import { useFormContext, useWatch } from "react-hook-form"
import { type SiteFormValues } from "./form-schema"
import { Button } from "../ui/button"
import { PlusCircle } from "../ui/icons"
import { toast } from "sonner"
import { EmptyCard } from "../ui/empty-card"
import { GlobeIcon } from "../ui/social-icons"
import { ConfirmDialog } from "../ui/confirm-dialog"
import { disconnectOutstandSocial } from "./disconnect-remote-accounts"
import { countSocialAccounts, getSocialAccountLimit, canConnectSocialAccount } from "@/lib/billing-limits"
import { connectionAddons } from '@/lib/billing/direct-plan'
import { effectiveBillingPlan } from "@/lib/billing/startup-trial"
import { useSite } from "@/app/context/SiteContext"
import { useBillingLimit } from "@/app/context/BillingLimitContext"
import { SocialAccountCard } from "./SocialAccountCard"
import {
  isOAuthConnectablePlatform,
  SOCIAL_PLATFORMS,
} from "./social-section-config"

interface SocialSectionProps {
  active: boolean
  onSave?: (data: SiteFormValues) => void
  siteId?: string
}

export function SocialSection({ active, onSave, siteId }: SocialSectionProps) {
  const { t } = useLocalization()
  const form = useFormContext<SiteFormValues>()
  const { currentSite } = useSite()
  const { showBillingLimit, showBillingLimitFromError } = useBillingLimit()
  const openAccountLimit = () => {
    showBillingLimit({
      kind: "accounts",
      current: countSocialAccounts(currentSite),
      limit: getSocialAccountLimit(effectiveBillingPlan(currentSite?.billing)) + connectionAddons(currentSite?.billing),
    })
  }
  const [savingCard, setSavingCard] = useState<number | null>(null)
  const socialMedia = useWatch({ control: form.control, name: "social_media", defaultValue: form.getValues("social_media") }) ?? []
  const [imageErrors, setImageErrors] = useState<Record<number, boolean>>({})
  const [socialToDelete, setSocialToDelete] = useState<number | null>(null)

  // Emit social networks update event whenever socialMedia changes
  useEffect(() => {
    if (active) {
      const socialNetworksData = socialMedia.map((social, index) => {
        const platform = social.platform || social.network
        const label = SOCIAL_PLATFORMS.find(p => p.value === platform)?.label || platform || t("settings.social.newNetwork")
        const account = social.username || social.handle || social.nickname
        return { id: `social-network-${index}`, title: account ? `${label} · ${account}` : label }
      });
      
      window.dispatchEvent(new CustomEvent('socialNetworksUpdated', { 
        detail: socialNetworksData 
      }));
    }
  }, [active, socialMedia, t]);

  const handleSave = async (index: number) => {
    if (!onSave) return
    setSavingCard(index)
    try {
      const formData = form.getValues()
      await onSave(formData)
      form.reset(formData)
    } catch (error) {
      console.error("Error saving social media:", error)
    } finally {
      setSavingCard(null)
    }
  }

  // Memoized functions for better performance
  const addSocialMedia = useCallback(() => {
    const limit = getSocialAccountLimit(effectiveBillingPlan(currentSite?.billing)) + connectionAddons(currentSite?.billing)
    const currentCount = countSocialAccounts(currentSite)
    if (!canConnectSocialAccount(currentSite)) {
      showBillingLimit({ kind: "accounts", current: currentCount, limit })
      return
    }

    const currentSocialMedia = form.getValues("social_media") || []
    const newSocialMedia = [{
      platform: "",
      url: "",
      isActive: false
    }, ...currentSocialMedia]
    form.setValue("social_media", newSocialMedia)
  }, [form, currentSite, showBillingLimit])

  const handleConnectAccount = useCallback(async (index: number) => {
    const social = socialMedia[index]
    if (!social?.platform || !siteId) return
    if (!isOAuthConnectablePlatform(social.platform)) return

    // Validate account limits
    const limit = getSocialAccountLimit(effectiveBillingPlan(currentSite?.billing)) + connectionAddons(currentSite?.billing)
    const currentCount = countSocialAccounts(currentSite)
    
    if (!social.isActive && !canConnectSocialAccount(currentSite)) {
      showBillingLimit({ kind: "accounts", current: currentCount, limit })
      return
    }

    try {
      setSavingCard(index)
      
      // When SSH_TUNNEL_URL (or NEXT_PUBLIC_SSH_TUNNEL_URL) is set, use it so OAuth redirects back to the tunnel.
      // In .env.local set NEXT_PUBLIC_SSH_TUNNEL_URL=https://xxx.trycloudflare.com (client needs NEXT_PUBLIC_)
      const tunnelBase = (process.env.NEXT_PUBLIC_SSH_TUNNEL_URL || '').replace(/\/$/, '')
      const isDevelopment = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
      const productionDomain = process.env.NEXT_PUBLIC_PRODUCTION_URL || 'https://app.makinari.com'
      // Force production to rule out tunnel: set NEXT_PUBLIC_FORCE_PRODUCTION_OAUTH_REDIRECT=true
      const forceProd = process.env.NEXT_PUBLIC_FORCE_PRODUCTION_OAUTH_REDIRECT === 'true'
      const redirectOrigin = forceProd ? productionDomain : (tunnelBase || (isDevelopment ? productionDomain : window.location.origin))

      const redirectUri = `${redirectOrigin}/api/social/callback/${social.platform}?siteId=${encodeURIComponent(siteId)}`
      
      
      const response = await fetch(
        `/api/social/${encodeURIComponent(social.platform)}/auth-url?siteId=${encodeURIComponent(siteId)}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            redirect_uri: redirectUri,
            tenant_id: siteId,
          }),
        }
      )
      
      const result = await response.json()
      
      if (result.success && result.data?.auth_url) {
        // Redirect to the OAuth URL
        window.location.href = result.data.auth_url
      } else {
        if (showBillingLimitFromError(result) || showBillingLimitFromError(result.error)) {
          return
        }
        throw new Error(result.error || t("settings.social.authError"))
      }
    } catch (error) {
      if (!showBillingLimitFromError(error)) {
        toast.error(error instanceof Error ? error.message : t("settings.social.connectError"))
      }
    } finally {
      setSavingCard(null)
    }
  }, [socialMedia, siteId, currentSite, showBillingLimit, showBillingLimitFromError, t])

  const removeSocialMedia = useCallback(async (index: number) => {
    const currentSocialMedia = form.getValues("social_media") || []
    const social = currentSocialMedia[index]
    try {
      await disconnectOutstandSocial(social || {}, siteId)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("settings.social.disconnectError"))
      throw error
    }
    const newSocialMedia = currentSocialMedia.filter((_, i) => i !== index)
    form.setValue("social_media", newSocialMedia, { shouldDirty: true })
    if (onSave) {
      await onSave(form.getValues())
    }
  }, [form, onSave, siteId, t])

  if (!active) return null

  return (
    <div id="social-networks-section" className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">{t("settings.nav.socialNetworks")}</h2>
          <p className="text-xs text-muted-foreground mt-1">
            {t("settings.social.intro")}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          type="button"
          onClick={addSocialMedia}
        >
          <PlusCircle className="mr-2 h-4 w-4" />
          {t("settings.social.add")}
        </Button>
      </div>

      <div className="space-y-6">
        {socialMedia.map((social, index) => (
          <SocialAccountCard
            key={`social-row-${index}`}
            canConnectAccount={canConnectSocialAccount(currentSite)}
            form={form}
            imageError={imageErrors[index] === true}
            index={index}
            isSaving={savingCard === index}
            onConnect={handleConnectAccount}
            onConnected={() => {
              toast.success(t("settings.social.blueskySuccess"))
              window.location.reload()
            }}
            onImageError={(failedIndex) => {
              setImageErrors((previous) => ({
                ...previous,
                [failedIndex]: true,
              }))
            }}
            onOpenAccountLimit={openAccountLimit}
            onRequestDelete={setSocialToDelete}
            onSave={handleSave}
            siteId={siteId}
            social={social}
          />
        ))}
        
        {socialMedia.length === 0 && (
          <EmptyCard 
            icon={<GlobeIcon size={40} />}
            title={t("settings.social.empty")}
            description={t("settings.social.emptyHint")}
            variant="fancy"
          />
        )}
      </div>

      <ConfirmDialog
        open={socialToDelete !== null}
        onOpenChange={(open) => {
          if (!open) setSocialToDelete(null)
        }}
        title={t("settings.social.deleteTitle")}
        description={t("settings.social.deleteHint")}
        cancelLabel={t("common.cancel")}
        confirmLabel={t("settings.social.delete")}
        variant="destructive"
        onConfirm={async () => {
          if (socialToDelete !== null) await removeSocialMedia(socialToDelete)
        }}
      />
    </div>
  )
}