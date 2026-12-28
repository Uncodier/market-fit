import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { peopleDemoSite } from '@/app/hr/live-request'
import { PortalHeader } from './portal-header'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = {
  title: 'Jobs',
  description: 'Explore open positions and apply without an account.',
  robots: { index: false, follow: false },
}

export default async function JobsLayout({ children }: { children: ReactNode }) {
  return <div className="flex min-h-screen flex-col bg-background pt-4 max-lg:has-[[data-apply-bar]]:pb-[calc(6rem+env(safe-area-inset-bottom))]">
    <PortalHeader demo={!!await peopleDemoSite()}/>
    <main className="min-w-0 flex-1 [overflow-wrap:anywhere]">
      {children}
    </main>
    <footer className="border-t bg-muted/30">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-7 text-sm text-muted-foreground md:px-8">
        <span>Powered by <strong className="font-black tracking-tight text-foreground">Makinari</strong></span>
        <span>No account required</span>
      </div>
    </footer>
  </div>
}