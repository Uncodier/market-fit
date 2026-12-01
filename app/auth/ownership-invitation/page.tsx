'use client'

import Link from 'next/link'
import { Suspense, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { exitDemoMode } from '@/lib/demo-utils'
import { isOwnershipInvitationPath, ownershipInvitationPath } from '@/lib/sites/ownership-invitation-path'
import { Card, CardContent, CardHeader, CardTitle } from '@/app/components/ui/card'
import { Button } from '@/app/components/ui/button'

const endpoint = '/api/sites/transfer-ownership/accept'
type Preview = { siteName: string; email: string }

async function loadPreview(path: string, id: string): Promise<Preview | null> {
  const url = new URL(window.location.href)
  const fragment = new URLSearchParams(url.hash.slice(1))
  const access = fragment.get('access_token'), refresh = fragment.get('refresh_token')
  // Never carry session material, demo selectors or redirect overrides forward.
  if (url.hash || url.pathname + url.search !== path) window.history.replaceState(window.history.state, '', path)
  exitDemoMode()
  if (fragment.has('error') || url.searchParams.has('error')) return null
  if (access || refresh) {
    if (!access || !refresh) return null
    const { error } = await createClient().auth.setSession({ access_token: access, refresh_token: refresh })
    if (error) return null
  }
  const res = await fetch(`${endpoint}?invitationId=${id}`, { cache: 'no-store' })
  if (res.status === 401 || res.status === 403) return null
  if (!res.ok) throw new Error()
  const data = await res.json()
  if (typeof data.email !== 'string' || typeof data.siteName !== 'string' || !data.siteName.trim()) throw new Error()
  return data
}

function Review({ id, path }: { id: string; path: string }) {
  const [preview, setPreview] = useState<Preview | null | undefined>(undefined)
  const [state, setState] = useState<'review' | 'sending' | 'accepted'>('review')
  const [error, setError] = useState('')
  const check = useRef<Promise<Preview | null> | null>(null)
  const submitting = useRef(false)
  useEffect(() => {
    let active = true
    check.current ??= loadPreview(path, id)
    void check.current.then(value => { if (active) setPreview(value) }, () => {
      if (active) setError('This invitation is unavailable. Check that you are signed in with the email address that received it, or ask the owner to resend it.')
    })
    return () => { active = false }
  }, [id, path])

  async function accept() {
    if (!preview || submitting.current) return
    submitting.current = true
    setState('sending'); setError('')
    try {
      const res = await fetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ invitationId: id }),
      })
      if (res.status === 401 || res.status === 403) { setPreview(null); return }
      if (res.status === 409) { setError('This invitation cannot be accepted. Check the account and ask the owner to review the transfer.'); return }
      if (!res.ok || (await res.json()).success !== true) throw new Error()
      setState('accepted')
    } catch {
      setError('Unable to confirm acceptance. Check your projects before trying again.')
    } finally {
      submitting.current = false
      setState(current => current === 'sending' ? 'review' : current)
    }
  }

  if (state === 'accepted') return <><p>You are now the primary owner of the site.</p><a className="underline" href="/projects">View projects</a></>
  if (preview === undefined) return error ? <p role="alert">{error}</p> : <p>Verifying your invitation…</p>
  if (!preview) return <><p>Sign in with the verified email address that received this invitation.</p><Link className="underline" href={`/auth?returnTo=${encodeURIComponent(path)}`}>Sign in</Link></>
  return <>
    <p>Signed in as {preview.email}. Accept to become the primary owner of <strong>{preview.siteName}</strong>. The previous owner will remain an administrator.</p>
    {error && <p role="alert">{error}</p>}
    <Button disabled={state === 'sending'} onClick={accept}>{state === 'sending' ? 'Accepting…' : 'Accept ownership'}</Button>
    <Link className="block underline" href={`/auth/set-password?returnTo=${encodeURIComponent(path)}`}>Set an account password first (optional)</Link>
  </>
}

function Invitation() {
  const id = useSearchParams().get('invitationId') || ''
  const path = ownershipInvitationPath(id)
  return isOwnershipInvitationPath(path) ? <Review key={id} id={id} path={path} /> : <p>This invitation link is invalid. Ask the owner to resend it.</p>
}

export default function OwnershipInvitationPage() {
  return <main className="min-h-screen flex items-center justify-center p-4"><Card className="w-full max-w-md">
    <CardHeader><CardTitle>Site ownership invitation</CardTitle></CardHeader>
    <CardContent className="space-y-4"><Suspense fallback={<p>Loading invitation…</p>}><Invitation /></Suspense></CardContent>
  </Card></main>
}