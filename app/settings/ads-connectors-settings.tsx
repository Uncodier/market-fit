"use client"

import { useCallback, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { Button } from "@/app/components/ui/button"
import { Dialog } from "@/app/components/ui/dialog"
import { EmptyCard } from "@/app/components/ui/empty-card"
import { Megaphone } from "@/app/components/ui/icons"
import { ConnectorError, ConnectorSiteScope } from "@/app/connectors/connector-feedback"
import { ConnectorRequestError, scopedConnectorPath } from "@/app/connectors/connector-request"
import { connectionDirectorySchema, type Connector } from "@/app/connectors/types"
import { useConnectorResource } from "@/app/connectors/use-connector-resource"
import { useLocalization } from "@/app/context/LocalizationContext"
import { useOptionalScreenAccess } from "@/app/context/ScreenAccessContext"
import { AdsConnectorsLoading } from "./ads-connectors-loading"
import { AdsPlatformCard } from "./ads-platform-card"
import { AdsPlatformSetup } from "./ads-platform-setup"
import { ADS_PLATFORMS, ADS_SETTINGS_NAV_KEY, adsPlatformSectionId, getAdsSettingsTitle, type AdsPlatform } from "./ads-settings-config"
import { SettingsContentLayout } from "./settings-content-layout"

export function AdsConnectorsSettings() {
  return <ConnectorSiteScope loading={<SettingsContentLayout><AdsConnectorsLoading /></SettingsContentLayout>}>
    {(siteId, scope) => <AdsWorkspace key={scope} siteId={siteId} />}
  </ConnectorSiteScope>
}

function AdsWorkspace({ siteId }: { siteId: string }) {
  const access = useOptionalScreenAccess()
  const demo = siteId.startsWith("demo-")
  if (access?.canAccessNavKey(ADS_SETTINGS_NAV_KEY) === false || access?.screenScopeStatus === "denied") {
    return <SettingsContentLayout><ConnectorError error={new ConnectorRequestError("access_denied", 403)} /></SettingsContentLayout>
  }
  if (!demo && access?.screenScopeStatus === "loading") {
    return <SettingsContentLayout><AdsConnectorsLoading /></SettingsContentLayout>
  }
  if (!demo && access?.screenScopeStatus === "unavailable") {
    return <SettingsContentLayout><ConnectorError error={new ConnectorRequestError("unavailable", 503)} retry={access.retryScreenScope} /></SettingsContentLayout>
  }
  return <AdsDirectory siteId={siteId} demo={demo} />
}

function AdsDirectory({ siteId, demo }: { siteId: string; demo: boolean }) {
  const { t } = useLocalization()
  const { data, error, reload } = useConnectorResource(demo ? null : scopedConnectorPath("connections", siteId), connectionDirectorySchema)
  const [selected, setSelected] = useState<AdsPlatform | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const dialogOpen = useRef(false)
  const close = useCallback(() => {
    dialogOpen.current = false
    setSelected(null)
  }, [])
  const restoreFocus = useCallback((event: Event) => {
    event.preventDefault()
    if (!dialogOpen.current) triggerRef.current?.focus()
  }, [])
  const title = getAdsSettingsTitle(t)
  const sections = useMemo(() => [{ id: "ads-platforms", title, children: data ? ADS_PLATFORMS.map(platform => ({
    id: adsPlatformSectionId(platform.slug), title: platform.name,
  })) : undefined }], [title, data])
  const accountsByPlatform = useMemo(() => {
    const accounts = new Map<string, Connector[]>()
    for (const account of data?.items ?? []) {
      const group = accounts.get(account.toolkit_slug)
      if (group) group.push(account)
      else accounts.set(account.toolkit_slug, [account])
    }
    return accounts
  }, [data])

  if (!demo && !data && !error) return <SettingsContentLayout><AdsConnectorsLoading /></SettingsContentLayout>

  return <SettingsContentLayout sections={sections}>
    <section id="ads-platforms" aria-labelledby="ads-platforms-title" className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 id="ads-platforms-title" className="text-2xl font-semibold tracking-tight">{title}</h2>
          <p className="text-xs text-muted-foreground">{t("adsConnectors.description")}</p>
        </div>
        {data && <Button asChild variant="outline" size="sm" className="min-h-11 sm:min-h-0"><Link href="/connectors" prefetch={false}>{t("connectors.browse")}</Link></Button>}
      </div>
      {demo ? <p role="status" className="text-sm text-muted-foreground">{t("adsConnectors.demoHelp")}</p>
        : error ? <ConnectorError error={error} retry={reload} />
        : data && <>
          {!data.can_manage && <p className="text-sm text-muted-foreground">{t("adsConnectors.managerHelp")}</p>}
          {!ADS_PLATFORMS.some(platform => accountsByPlatform.has(platform.slug)) && (
            <EmptyCard variant="fancy" icon={<Megaphone />} title={t('workspaceEmpty.ads.title')}
              description={t('workspaceEmpty.ads.description')} contentClassName="min-h-44 py-5" />
          )}
          <div className="space-y-4">
            {ADS_PLATFORMS.map(platform => <AdsPlatformCard key={platform.slug} platform={platform} siteId={siteId}
              accounts={accountsByPlatform.get(platform.slug) ?? []} canManage={data.can_manage} onConnect={(choice, trigger) => {
                triggerRef.current = trigger
                dialogOpen.current = true
                setSelected(choice)
              }} />)}
          </div>
          <Dialog open={selected !== null} onOpenChange={open => { if (!open) close() }}>
            {selected && <AdsPlatformSetup key={selected.slug} platform={selected} siteId={siteId} onClose={close} onCloseAutoFocus={restoreFocus} />}
          </Dialog>
        </>}
    </section>
  </SettingsContentLayout>
}