"use client"

import { useLocalization } from "@/app/context/LocalizationContext"
import { AdsConnectorsShape } from "./ads-connectors-shape"

export function AdsConnectorsLoading() {
  const { t } = useLocalization()
  return <AdsConnectorsShape label={t("adsConnectors.loading")} />
}
