import Image from 'next/image'
import type { ReactNode } from 'react'
import { Check, Clock } from '@/app/components/ui/icons'
import { SectionCard, SectionCardContent, SectionCardHeader } from '@/app/components/ui/section-card'
import { LicenseCardFooter } from '@/app/licenses/license-card-footer'

function LicenseArtwork({ compact }: { compact: boolean }) {
  return <div aria-hidden="true" className={`pointer-events-none absolute -right-28 top-1/2 h-[360px] w-[360px] -translate-y-1/2 opacity-40 ${compact ? 'sm:opacity-60' : 'sm:-right-16 sm:opacity-100'}`}>
    <svg viewBox="0 0 360 360" fill="none" className="h-full w-full text-[#c5f39b]">
      {Array.from({ length: 36 }, (_, i) => (
        <ellipse key={i} cx="180" cy="180" rx={72 + 2.5 * i} ry={114 + 2 * i}
          transform={`rotate(${i * 4 - 48} 180 180)`} stroke="currentColor" strokeOpacity={0.55 - i / 100} strokeWidth="0.8" />
      ))}
    </svg>
    {!compact && <Image src="/images/isotipo.svg" alt="" width={54} height={63} className="absolute left-1/2 top-1/2 hidden -translate-x-1/2 -translate-y-1/2 opacity-95 sm:block" />}
  </div>
}

type HeaderProps = {
  state: 'confirmed' | 'pending' | 'review' | 'summary'
  status: string
  title: ReactNode
  subtitle?: ReactNode
}

export function CheckoutHeader({ state, status, title, subtitle }: HeaderProps) {
  const review = state === 'review'
  return <SectionCardHeader className={`relative isolate shrink-0 overflow-hidden bg-[#161916] p-5 text-white ${review ? 'sm:px-6' : 'sm:p-8'}`}>
    {state !== 'pending' && <>
      <LicenseArtwork compact={review} />
      <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-r from-[#161916] via-[#161916]/90 to-transparent sm:via-[#161916]/75" />
    </>}
    <div className={`relative flex flex-wrap items-center justify-between gap-3 ${review ? 'pr-8' : ''}`}>
      <Image src="/images/combination_mark.png" alt="Makinari" width={160} height={20} loading="eager"
        className="h-auto w-32 max-w-full brightness-0 invert sm:w-40" />
      {!review && <span className="text-xs text-white/70">Stripe Checkout</span>}
    </div>
    <div className={`relative space-y-2 [overflow-wrap:anywhere] ${review ? 'mt-5' : 'mt-9 sm:mt-12'}`}>
      <div className={`flex items-center gap-2 text-sm font-medium ${state === 'pending' ? 'text-amber-200' : 'text-[#cbf7a3]'}`}>
        {state === 'confirmed' && <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[#cbf7a3] text-[#161916]"><Check size={15} aria-hidden /></span>}
        {state === 'pending' && <Clock size={18} aria-hidden />}
        {status}
      </div>
      {review ? title : <h1 className="text-3xl font-semibold tracking-tight sm:text-[2.5rem] sm:leading-tight">{title}</h1>}
      {subtitle && <div className="text-sm text-white/85 sm:text-base">{subtitle}</div>}
    </div>
  </SectionCardHeader>
}

export function CheckoutReceipt({ children, detail, action, footerLabel = 'Receipt actions', ...header }: HeaderProps & {
  children: ReactNode; detail?: ReactNode; action: ReactNode; footerLabel?: string
}) {
  return <main className="flex min-h-[100dvh] flex-col bg-[#f4f5f1] px-4 py-6 text-foreground dark:bg-background sm:px-8">
    <div className="m-auto w-full max-w-[620px]">
      <SectionCard className="rounded-[22px] border-black/10 shadow-[0_16px_50px_-18px_rgba(30,40,21,0.18)] dark:border-white/15">
        <CheckoutHeader {...header} />
        <SectionCardContent className="space-y-5 p-5 text-sm leading-relaxed sm:px-8 sm:py-7">
          {children}
        </SectionCardContent>
        <LicenseCardFooter label={footerLabel} detail={detail}>{action}</LicenseCardFooter>
      </SectionCard>
    </div>
  </main>
}