"use client"

import Link from "next/link"
import { Badge } from "@/app/components/ui/badge"
import { Button } from "@/app/components/ui/button"
import { PlusCircle } from "@/app/components/ui/icons"
import { SectionCard, SectionCardContent, SectionCardHeader, SectionCardTitle } from "@/app/components/ui/section-card"
import { useLocalization } from "@/app/context/LocalizationContext"
import { connectorStatus } from "@/app/connectors/connector-account-status"
import { ConnectorLogo, connectorToolkitLogo } from "@/app/connectors/connector-logo"
import type { Connector } from "@/app/connectors/types"
import { adsPlatformSectionId, type AdsPlatform } from "./ads-settings-config"

export function AdsPlatformCard({ platform, accounts, siteId, canManage, onConnect }: {
  platform: AdsPlatform
  accounts: readonly Connector[]
  siteId: string
  canManage: boolean
  onConnect: (platform: AdsPlatform, trigger: HTMLButtonElement) => void
}) {
  const { t } = useLocalization()
  const id = adsPlatformSectionId(platform.slug)
  const connectLabel = t(accounts.length ? "adsConnectors.addAccount" : "adsConnectors.connect")

  return <SectionCard id={id} role="region" aria-labelledby={`${id}-title`}>
    <SectionCardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-full border border-border/70 bg-muted/50">
          <ConnectorLogo src={connectorToolkitLogo(platform.slug)} name={platform.name} compact />
        </span>
        <div className="min-w-0">
          <SectionCardTitle id={`${id}-title`} className="break-words">{platform.name}</SectionCardTitle>
          {!accounts.length && <p className="mt-0.5 text-xs text-muted-foreground">
            {t(canManage ? "adsConnectors.notConnected" : "connectors.noVisibleAccounts")}
          </p>}
        </div>
      </div>
      {canManage && <Button type="button" variant="outline" size="sm" className="min-h-11 gap-2 sm:min-h-0"
        aria-label={t(accounts.length ? "adsConnectors.addPlatformAccount" : "adsConnectors.connectPlatform", { platform: platform.name })}
        onClick={event => onConnect(platform, event.currentTarget)}>
        <PlusCircle className="size-4 shrink-0" aria-hidden />{connectLabel}
      </Button>}
    </SectionCardHeader>
    {!!accounts.length && <SectionCardContent>
      <ul className="space-y-2">{accounts.map(account => {
        const status = connectorStatus(account)
        const active = status === "active"
        const query = new URLSearchParams({ connector: account.id, workspace: siteId })
        const actionLabel = t(canManage ? "adsConnectors.manage" : "adsConnectors.view")
        return <li key={account.id} className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-border/60 bg-muted/20 p-3">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="break-words text-sm font-medium">{account.display_name}</p>
            <Badge variant="outline" className={active ? "border-transparent bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300" : "text-muted-foreground"}>
              {t(active ? "connectors.connected" : `connectors.status.${status}`)}
            </Badge>
          </div>
          <Button asChild variant="ghost" size="sm" className="min-h-11 sm:min-h-0">
            <Link href={`/connectors/${platform.slug}?${query}`} prefetch={false} aria-label={`${actionLabel}: ${account.display_name}`}>
              {actionLabel}
            </Link>
          </Button>
        </li>
      })}</ul>
    </SectionCardContent>}
  </SectionCard>
}