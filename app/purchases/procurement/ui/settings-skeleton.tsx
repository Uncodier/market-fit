'use client'

import { useProcurementI18n } from '../i18n/use-procurement-i18n'
import { PortalSettingsShape, ProcurementSettingsShape } from './settings-shape'

export function PortalSettingsSkeleton() {
  const { t } = useProcurementI18n()
  return <PortalSettingsShape label={t('procurement.policy.portal.loading')} />
}

export function ProcurementSettingsSkeleton({ includePortal = true }: { includePortal?: boolean }) {
  const { t } = useProcurementI18n()
  return <ProcurementSettingsShape includePortal={includePortal} label={t('procurement.common.loadingContent')}
    portalLabel={t('procurement.policy.portal.loading')} />
}
