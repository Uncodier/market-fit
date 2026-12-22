'use client'

import { useState, type ReactNode } from 'react'
import { Button } from '@/app/components/ui/button'
import { Checkbox } from '@/app/components/ui/checkbox'
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from '@/app/components/ui/dialog'
import { ArrowRight } from '@/app/components/ui/icons'
import { plans } from '@/config/lifetime-launch.json'
import terms from '@/config/lifetime-license-terms.json'

type Props = { plan: keyof typeof plans; stage: number; children: ReactNode }

export function LaunchButton({ plan, stage, children }: Props) {
  const [open, setOpen] = useState(false)
  const [accepted, setAccepted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function checkout() {
    if (busy || !accepted) return
    setError('')
    setBusy(true)
    try {
      const result = await fetch(`/api/licenses/launch/${plan}`, {
        method: 'POST', redirect: 'error',
        headers: { 'x-launch-stage': String(stage), 'x-accepted-lifetime-terms': terms.version },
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
  return <div className="w-full space-y-3 py-1 text-sm sm:px-3">
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-2.5">
        <Checkbox id="accept-license" className="mt-0.5 h-4 w-4 border-foreground/40" required
          checked={accepted} onCheckedChange={value => setAccepted(value === true)} disabled={busy}
          aria-labelledby="license-prefix license-title" />
        <div>
          <label id="license-prefix" className="cursor-pointer" htmlFor="accept-license">I accept the</label>{' '}
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger id="license-title" disabled={busy} className="text-left font-medium underline underline-offset-4">
              Lifetime License Agreement
            </DialogTrigger>
            <DialogContent size="lg">
              <DialogHeader>
                <DialogTitle>Lifetime License Agreement</DialogTitle>
                <DialogDescription>
                  {plans[plan].name} Lifetime is listed as {plan === 'founder' ? 'Engine' : 'Foundry'} Lifetime in this agreement.
                </DialogDescription>
              </DialogHeader>
              <DialogBody tabIndex={0} role="region" aria-label="Agreement text">{children}</DialogBody>
              <DialogFooter className="sm:items-center sm:justify-between">
                <a href={terms.url} target="_blank" rel="noopener noreferrer" className="py-2 text-center text-sm underline underline-offset-4">Open in a new tab</a>
                <Button type="button" data-permission="allow" onClick={() => { setAccepted(true); setOpen(false) }}>
                  {accepted ? 'Back to checkout' : 'Accept agreement'}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          <p className="mt-1 text-xs text-muted-foreground">Stripe will ask you to confirm before paying.</p>
        </div>
      </div>
      <Button type="button" data-permission="allow" disabled={!accepted || busy} onClick={checkout} className="shrink-0">
        {busy ? 'Checking availability…' : <>Continue to Stripe <ArrowRight size={16} aria-hidden /></>}
      </Button>
    </div>
    {error && <p role="alert" className="text-destructive">{error}</p>}
  </div>
}