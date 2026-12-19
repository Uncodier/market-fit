'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Button } from '@/app/components/ui/button'
import { EmptyCard } from '@/app/components/ui/empty-card'
import { useAuthContext } from '@/app/components/auth/auth-context'
import { fetchRead } from '@/lib/http/fetch-read'
import { accountInventory, type AccountInventory, type PurchasedLicense } from './license-model'
import { LicenseCard, type LicenseAction } from './license-card'

export function LicenseInventory({ actorId }: { actorId: string }) {
  const { user, isLoading } = useAuthContext()
  if (isLoading) return <p role="status">Checking account…</p>
  // Retire the old account's in-memory list on sign-out or account changes, including across tabs.
  if (!user || user.is_anonymous || !user.email_confirmed_at || user.id !== actorId) {
    return <p>Your session changed. <a className="underline" href="/licenses">Reload licenses</a> to continue.</p>
  }
  return <InventoryForAccount key={`${actorId}:${user.email ?? ''}`} actorId={actorId} />
}

function InventoryForAccount({ actorId }: { actorId: string }) {
  const [inventory, setInventory] = useState<AccountInventory | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [scheduled, setScheduled] = useState<string[]>([])
  const mutation = useRef(false)
  const pending = useRef<AbortController | null>(null)
  const mounted = useRef(false)

  const refresh = useCallback(async () => {
    pending.current?.abort()
    const read = new AbortController()
    pending.current = read
    try {
      const response = await fetchRead('/api/licenses', { cache: 'no-store', credentials: 'same-origin', signal: read.signal })
      if (!response.ok) throw new Error(response.status === 401 || response.status === 403
        ? 'Access could not be verified. Sign in to your verified purchaser account.' : 'Unable to load licenses. Try refreshing the list.')
      const result = accountInventory.parse(await response.json())
      if (result.actorId !== actorId) throw new Error('Your account changed. Reload this page to continue.')
      if (!read.signal.aborted) { setError(''); setInventory(result) }
    } catch (cause) {
      if (!read.signal.aborted) {
        setInventory(null)
        setError(cause instanceof Error && cause.constructor === Error ? cause.message : 'Unable to load licenses. Try refreshing the list.')
      }
    }
  }, [actorId])

  useEffect(() => {
    mounted.current = true
    // A superseded/Strict Mode mount must not start an account lookup.
    let active = true
    queueMicrotask(() => { if (active) void refresh() })
    return () => { active = false; mounted.current = false; pending.current?.abort() }
  }, [refresh])

  const change = async (action: LicenseAction, license: PurchasedLicense, siteId: string) => {
    if (mutation.current) return
    mutation.current = true
    setBusy(true); setNotice(''); setError(''); setInventory(null)
    let feedback = 'The result could not be confirmed. Refresh before trying again.'
    try {
      const response = await fetch(`/api/licenses/${action}`, { method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(action === 'subscription'
          ? { licenseId: license.id } : { licenseId: license.id, siteId }), signal: AbortSignal.timeout(60_000) })
      const body = await response.json()
      const ok = response.ok && body?.success === true
      if (ok) {
        feedback = action === 'redeem' ? 'License activated.' : action === 'deactivate' ? 'License deactivated. Choose a site to activate it again.' : 'Cancellation scheduled.'
        if (action === 'subscription' && mounted.current) setScheduled(ids => [...ids, license.id])
      } else if (!response.ok && typeof body?.error === 'string') feedback = body.error
    } catch { /* An ambiguous write is never automatically retried. Reconcile the list instead. */ }
    try {
      if (mounted.current) { await refresh(); if (mounted.current) setNotice(feedback) }
    } finally {
      mutation.current = false
      if (mounted.current) setBusy(false)
    }
  }

  const empty = inventory?.licenses.length === 0
  const refreshButton = <Button variant="outline" disabled={busy || (!inventory && !error)} onClick={() => { setNotice(''); setInventory(null); setError(''); void refresh() }}>Refresh licenses</Button>

  return <section aria-label="Purchased licenses" className="space-y-4">
    <p className="text-sm">Choose an eligible site you own or administer. If you need a new site, create one first, then return here to activate.</p>
    <div className="flex flex-wrap gap-2"><Button asChild variant="outline"><Link href="/create-site?from=licenses">Create a site</Link></Button>
      {!empty && refreshButton}</div>
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    {!inventory && !error && <p role="status">{busy ? 'Updating licenses…' : 'Loading licenses…'}</p>}
    {empty && <EmptyCard title="No purchases found for this account" description="For a new purchase, verify the email you used at checkout. For an activated license, sign in to the account that activated it. A recent payment may take a moment to appear; do not buy again." footer={refreshButton} />}
    {inventory?.licenses.map(license => <LicenseCard key={license.id} license={license} sites={inventory.sites} busy={busy}
      cancellationScheduled={scheduled.includes(license.id)} onChange={change} />)}
  </section>
}