import Link from 'next/link'
import { PdpCtaButton } from '@/app/components/commerce/pdp/PdpCtaButton'
import { PdpMobileBuyBar } from '@/app/components/commerce/pdp/PdpMobileBuyBar'
import { cn } from '@/lib/utils'
import { ArrowRight, FileText, Mail, Shield } from '@/app/components/ui/icons'
import { PortalHero } from '../../portal-hero'
import { PositionLink } from '../../position-link'
import { loadJob, type JobRoute } from '../../public-data'

// Format only plain-text paragraphs and dash lists. Never interpret employer
// copy as HTML, links or remote media.
function Description({text}:{text:string}) {
  return <div className="space-y-6 leading-relaxed">
    {text.trim().split(/\r?\n\s*\r?\n/).map((paragraph,index)=>{
      const lines=paragraph.split(/\r?\n/)
      const firstBullet=lines.findIndex(line=>/^[-•]\s+/.test(line))
      if (firstBullet<0 || firstBullet>1 || !lines.slice(firstBullet).every(line=>/^[-•]\s+/.test(line))) {
        return <p key={index} className="whitespace-pre-wrap text-foreground/80">{paragraph}</p>
      }
      return <div key={index} className="space-y-3">
        {firstBullet===1 && <h3 className="text-xl font-bold tracking-tight">{lines[0]}</h3>}
        <ul className="list-disc space-y-2 pl-5 text-foreground/80 marker:text-muted-foreground">
          {lines.slice(firstBullet).map((line,i)=><li className="pl-1" key={i}>{line.slice(1).trim()}</li>)}
        </ul>
      </div>
    })}
  </div>
}

export default async function Page({ params }: { params: Promise<JobRoute> }) {
  const { employer, job } = await loadJob(await params)
  const base = `/jobs/${employer.slug}`
  const others=employer.jobs.filter(other=>other.open && other.slug!==job.slug).slice(0,3)
  return <>
    <PortalHero employer={employer} job={job}/>
    <div className="mx-auto grid max-w-7xl items-start gap-8 px-4 py-8 md:px-8 md:py-12 lg:grid-cols-[minmax(0,2fr)_minmax(20rem,1fr)] lg:gap-16">
      <article className="min-w-0 space-y-9">
        <section className="space-y-4">
          <h2 className="text-2xl font-bold tracking-tight md:text-3xl">About the role</h2>
          <Description text={job.description}/>
        </section>
        {employer.about.trim() && <section className="space-y-3 border-t pt-8">
          <h2 className="text-2xl font-bold tracking-tight">About {employer.name}</h2>
          <p className="whitespace-pre-wrap leading-relaxed text-foreground/80">{employer.about}</p>
        </section>}
        {others.length>0 && <section className="space-y-4 border-t pt-8">
          <h2 className="text-2xl font-bold tracking-tight">More open positions</h2>
          <ul className="space-y-3">{others.map(other=><li key={other.slug}><PositionLink job={other} base={base}/></li>)}</ul>
        </section>}
      </article>
      <aside aria-label="Application" data-apply-bar={job.open || undefined} className={cn('relative min-w-0 space-y-5 lg:sticky lg:top-28 lg:order-last lg:-mt-24',!job.open && 'order-first')}>
        <div className="space-y-5 rounded-3xl border bg-card p-5 shadow-lg shadow-black/5 sm:p-7">
          {job.open ? <>
            <div className="flex items-center gap-2 text-sm font-medium text-emerald-700 dark:text-emerald-400">
              <span className="size-2 rounded-full bg-emerald-500"/>Accepting applications
            </div>
            <h2 className="text-2xl font-bold tracking-tight">Apply to {employer.name}</h2>
            <ul className="space-y-3 text-sm text-muted-foreground">
              <li className="flex items-center gap-3"><Mail/>Your name and email address</li>
              <li className="flex items-center gap-3"><FileText/>Your resume in plain text</li>
            </ul>
            <PdpMobileBuyBar fullWidthCta className="z-30 pb-[calc(1rem+env(safe-area-inset-bottom))] lg:static lg:block lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none lg:backdrop-blur-none">
              <PdpCtaButton asChild className="gap-2 rounded-full sm:text-base">
                <Link href={`${base}/${job.slug}/apply`}>Apply for this position <ArrowRight/></Link>
              </PdpCtaButton>
            </PdpMobileBuyBar>
            <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground"><Shield size={15}/>No account required</p>
          </> : <>
            <h2 className="text-xl font-bold">Applications closed</h2>
            <p className="text-sm leading-relaxed text-muted-foreground">This position is not accepting applications right now.</p>
            <PdpCtaButton asChild variant="outline" className="rounded-full sm:text-base"><Link href={base}>Explore open roles</Link></PdpCtaButton>
          </>}
        </div>
        {employer.talent && <p className="text-center text-sm text-muted-foreground">Looking for a different role?{' '}
          <Link className="font-semibold text-foreground underline underline-offset-4" href={`${base}/talent`}>Join the talent pool</Link></p>}
      </aside>
    </div>
  </>
}