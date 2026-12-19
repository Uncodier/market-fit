import { useCallback, useState, useSyncExternalStore } from 'react'
import type { BillingInterval } from '@/lib/billing-pricing'
import { preferredBillingInterval, rememberBillingInterval } from '@/lib/billing-interval-preference'

function listen(onChange: () => void) {
  window.addEventListener('storage', onChange)
  window.addEventListener('popstate', onChange)
  return () => { window.removeEventListener('storage', onChange); window.removeEventListener('popstate', onChange) }
}

/** A display preference only. Do not expose the previous site's local override
 * when switching sites or when confirmed billing changes the stored interval. */
export function useBillingIntervalChoice(siteId: string | undefined, current: BillingInterval) {
  const [choice, setChoice] = useState<{ siteId?: string; current: BillingInterval; interval: BillingInterval } | null>(null)
  const preference = useSyncExternalStore(listen, useCallback(() => preferredBillingInterval(current), [current]), () => current)
  return [choice && choice.siteId === siteId && choice.current === current ? choice.interval : preference,
    (interval: BillingInterval) => { rememberBillingInterval(interval); setChoice({ siteId, current, interval }) }] as const
}