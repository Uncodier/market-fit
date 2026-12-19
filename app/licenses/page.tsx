import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { LicenseAccessError, requireLicenseAccount } from './license-account.server'
import { LicenseInventory } from './license-inventory'

export const metadata: Metadata = { title: 'My licenses | Makinari', robots: { index: false, follow: false } }

export default async function LicensesPage() {
  let actorId: string | undefined
  let status = 503
  let message = 'Your account could not be verified right now. Reload this page to try again.'
  try { actorId = (await requireLicenseAccount()).actorId }
  catch (error) { if (error instanceof LicenseAccessError) { status = error.status; message = error.message } }
  if (!actorId && status === 401) redirect('/auth?returnTo=%2Flicenses')

  return <main className="mx-auto max-w-3xl space-y-6 px-5 py-12">
    <nav className="flex gap-5 text-sm text-muted-foreground"><Link href="/profile">Profile</Link><Link href="/projects">Projects</Link></nav>
    <header className="space-y-2"><h1 className="text-3xl font-semibold">My licenses</h1>
      <p className="text-muted-foreground">Activate new purchases with your verified checkout email. Activated licenses stay with this account.</p></header>
    {actorId ? <LicenseInventory actorId={actorId} /> : <div className="space-y-3"><p role="alert">{message}</p>
      {status === 403 && <a href="/api/auth/logout" className="underline">Sign out to use a different account</a>}</div>}
  </main>
}