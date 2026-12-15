"use client"

import type { ComponentProps } from "react"
import { DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/app/components/ui/dialog"
import { Skeleton } from "@/app/components/ui/skeleton"
import { useLocalization } from "@/app/context/LocalizationContext"
import { ConnectAccount } from "@/app/connectors/connector-connect-account"
import { ConnectorError } from "@/app/connectors/connector-feedback"
import { ConnectorRequestError, scopedConnectorPath } from "@/app/connectors/connector-request"
import { detailSchema } from "@/app/connectors/types"
import { useConnectorResource } from "@/app/connectors/use-connector-resource"
import type { AdsPlatform } from "./ads-settings-config"

export function AdsPlatformSetup({ platform, siteId, onClose, onCloseAutoFocus }: {
  platform: AdsPlatform
  siteId: string
  onClose: () => void
  onCloseAutoFocus: ComponentProps<typeof DialogContent>["onCloseAutoFocus"]
}) {
  const { t } = useLocalization()
  const { data, error, reload } = useConnectorResource(scopedConnectorPath(`catalog/${platform.slug}`, siteId), detailSchema)
  const title = t("adsConnectors.connectPlatform", { platform: platform.name })

  // The Ads flow only uses hosted setup, never the pre-onboarding Ask start.
  if (data?.toolkit.slug === platform.slug && (data.connection_setup || !data.can_manage)) {
    return <ConnectAccount siteId={siteId} detail={data} onChanged={reload}
      embedded={{ title, source: "ads_settings", onClose, onCloseAutoFocus }} />
  }

  const failure = error ?? (data ? new ConnectorRequestError(data.toolkit.slug === platform.slug
    ? "connector_setup_unavailable" : "provider_invalid_response") : undefined)
  const status = failure instanceof ConnectorRequestError ? failure.status : 0
  return <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
    <DialogHeader>
      <DialogTitle>{title}</DialogTitle>
      <DialogDescription>{t("adsConnectors.setupHelp", { platform: platform.name })}</DialogDescription>
    </DialogHeader>
    <DialogBody>
      {status === 404 ? <p role="status" className="text-sm text-muted-foreground">{t("adsConnectors.unavailable")}</p>
        : failure ? <ConnectorError error={failure} retry={status === 401 || status === 403 ? undefined : reload} />
        : <div role="status" aria-label={t("adsConnectors.loadingSetup")} aria-busy="true" className="space-y-2">
          <Skeleton aria-hidden="true" className="h-4 w-full motion-reduce:animate-none" />
          <Skeleton aria-hidden="true" className="h-4 w-3/4 motion-reduce:animate-none" />
        </div>}
    </DialogBody>
  </DialogContent>
}