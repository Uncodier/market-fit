'use client'

import { useState } from 'react'
import { Button } from '@/app/components/ui/button'
import { SectionCard, SectionCardContent, SectionCardHeader } from '@/app/components/ui/section-card'
import { canRedeemLicense, licenseNames, type ManagedSite, type PurchasedLicense } from './license-model'
import { LifetimeCreditTerms, LifetimeTermsLink } from './lifetime-license-terms'
import { LicenseCardFooter } from './license-card-footer'

export type LicenseAction = 'redeem' | 'deactivate' | 'subscription'
type Props = {
  license: PurchasedLicense; sites: ManagedSite[]; busy: boolean; cancellationScheduled: boolean
  onChange: (action: LicenseAction, license: PurchasedLicense, siteId: string) => Promise<void>
}

export function LicenseCard({ license, sites, busy, cancellationScheduled, onChange }: Props) {
  const [selected, select] = useState('')
  const [confirming, confirm] = useState<LicenseAction | null>(null)
  const site = sites.find(s => s.id === license.site_id)
  const monthly = license.sku === 'credits_monthly'
  const active = license.status === 'active'
  const date = license.current_period_end && new Date(license.current_period_end).toLocaleDateString(undefined, {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  })
  const available = canRedeemLicense(license)
  const target = sites.find(s => s.id === selected)
  const status = { active: license.site_id ? 'Activated' : 'Ready to activate', expired: 'Paid period ended', suspended: 'Suspended', revoked: 'Revoked' }[license.status]

  return <SectionCard>
    <SectionCardHeader title={licenseNames[license.sku]} description={status} />
    <SectionCardContent className="space-y-4 text-sm">
      {license.site_id && <p>Assigned site: <strong>{site?.name || 'A site you no longer manage'}</strong></p>}
      {monthly ? <p>$10 per month · 50 included credits per paid month. Once activated, this subscription cannot move to a different site.
        {date && <> Current paid period ends {date} (UTC).</>}</p>
        : <><p>Lifetime access for one site at a time. Deactivate it before moving it. Moving does not restart the promotional period or refill spent credits.</p>
          <LifetimeCreditTerms credits={license.sku === 'foundry_lifetime' ? 100 : 20} /></>}
      {available && sites.length > 0 && <div className="space-y-2">
        <label className="block font-medium" htmlFor={`site-${license.id}`}>Site to activate</label>
        <select id={`site-${license.id}`} disabled={busy} value={selected} onChange={event => { select(event.target.value); confirm(null) }}
          className="h-10 w-full rounded-md border bg-background px-3 sm:max-w-sm">
          <option value="">Choose a site you manage</option>
          {sites.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>}
      {available && !sites.length && <p>No managed sites available. Create a site or ask a site owner about access.</p>}
      {cancellationScheduled && <p role="status">Cancellation scheduled. Your subscription will not renew at the end of this paid period.</p>}
      {confirming && <div className="rounded-lg border border-border/70 bg-muted/30 p-4">
        <p>{confirming === 'redeem' ? <><strong>Activate on {target?.name}?</strong> Existing paid coverage cannot be replaced. If this site has an active Startup trial, activation ends it immediately and expires unused trial credits. Purchased credit packs are unaffected.</>
          : confirming === 'deactivate' ? <><strong>Deactivate on {site?.name}?</strong> This site will lose the license benefits immediately. You can then activate the license on another eligible site.</>
          : <><strong>Stop monthly renewal?</strong> This will cancel your subscription at the end of its paid period. It does not transfer the license or issue a refund.</>}</p>
      </div>}
    </SectionCardContent>
    <LicenseCardFooter label="License actions" detail={monthly ? 'Monthly subscription' : <LifetimeTermsLink />}>
      {confirming ? <>
        <Button type="button" variant="outline" disabled={busy} onClick={() => confirm(null)}>Go back</Button>
        <Button type="button" disabled={busy || (confirming === 'redeem' && !target)} onClick={() => {
          const action = confirming
          confirm(null)
          void onChange(action, license, action === 'redeem' ? selected : license.site_id || '')
        }}>{confirming === 'redeem' ? 'Confirm activation' : confirming === 'deactivate' ? 'Confirm deactivation' : 'Confirm cancellation'}</Button>
      </> : <>
        {monthly && license.status !== 'revoked' && !cancellationScheduled && <Button type="button" variant="outline" disabled={busy} onClick={() => confirm('subscription')}>Stop renewal</Button>}
        {available && !!sites.length && <Button type="button" disabled={busy || !target} onClick={() => confirm('redeem')}>Activate license</Button>}
        {!monthly && active && site && <Button type="button" variant="outline" disabled={busy} onClick={() => confirm('deactivate')}>Deactivate license</Button>}
      </>}
    </LicenseCardFooter>
  </SectionCard>
}