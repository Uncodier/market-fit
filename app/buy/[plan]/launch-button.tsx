'use client'

import { useState } from 'react'
import { Button } from '@/app/components/ui/button'

export function LaunchButton({ plan, stage }: { plan: string; stage: number }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function checkout() {
    if (busy) return
    setBusy(true)
    try {
      const result = await fetch(`/api/licenses/launch/${plan}`, {
        method: 'POST', headers: { 'x-launch-stage': String(stage) }, redirect: 'error',
      })
      if (result.status === 409) { window.location.reload(); return }
      if (!result.ok) throw new Error()
      const target = new URL((await result.json()).url)
      if (target.origin !== 'https://checkout.stripe.com') throw new Error()
      window.location.assign(target.href)
    } catch {
      setError('Unable to start checkout. Please try again later.')
      setBusy(false)
    }
  }
  return <>
    <Button type="button" data-permission="allow" disabled={busy} onClick={checkout}>{busy ? 'Checking availability…' : 'Continue to Stripe'}</Button>
    {error && <p role="alert">{error}</p>}
  </>
}