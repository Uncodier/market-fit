import Image from 'next/image'
import Link from 'next/link'
import { ArrowLeft, ArrowDown, Building, MapPin } from '@/app/components/ui/icons'
import { PdpMetricChips } from '@/app/components/commerce/pdp/PdpMetricChips'
import { ShopHeroSlide, shopHeroFrameClass, shopHeroImageClass, shopHeroTitleClass } from '@/app/shop/[siteSlug]/ShopHeroSlide'
import { cn } from '@/lib/utils'
import type { Employer, Job } from './public-data'

type Brand=Pick<Employer,'name'|'slug'|'about'|'preview'>

export function PortalHero({employer,job,hasOpenings}:{employer:Brand;job?:Job;hasOpenings?:boolean}) {
  const title=job?.title ?? `Careers at ${employer.name}`
  const about=employer.about.trim()
  return <header className={cn(shopHeroFrameClass,'h-auto bg-slate-950 md:h-auto',
    '[&>div]:min-h-[340px] md:[&>div]:min-h-[390px] [&>div>div:last-child]:pb-12 [&>div>div:last-child]:pt-32',
    !job && 'md:[&>div]:min-h-[450px] [&>div>div:last-child]:pb-20')}>
    <ShopHeroSlide background={<>
      <Image src={employer.preview?'/images/jobs/studio.webp':'/images/auth-prism.webp'} alt="" fill unoptimized
        loading="eager" fetchPriority="high" className={cn(shopHeroImageClass,'object-center')}/>
      <div className="absolute inset-0 bg-slate-950/35 md:bg-slate-950/10"/>
    </>}>
      {job && <Link href={`/jobs/${employer.slug}`} className="mb-5 inline-flex max-w-full items-center gap-2 text-sm font-semibold text-white/90 hover:underline">
        <ArrowLeft className="size-4 shrink-0"/>All jobs at {employer.name}
      </Link>}
      <h1 className={cn(shopHeroTitleClass,'max-w-full text-balance text-[2.15rem] tracking-tight leading-[1.05] md:max-w-3xl md:leading-[1.05]')}>{title}</h1>
      {job ? <PdpMetricChips className="max-w-full justify-center md:justify-start lg:max-w-[60%]"
        chipClassName="min-w-0 max-w-full border border-white/25 bg-white/15 text-white backdrop-blur-md"
        chips={[
          {icon:<Building className="size-4"/>,label:employer.name},
          !!job.location && {icon:<MapPin className="size-4"/>,label:job.location},
        ]}/> : <>
        {about && about.length<=240 && <p className="max-w-xl whitespace-pre-wrap text-base leading-relaxed text-white/90 md:text-lg">{about}</p>}
        {hasOpenings && <a href="#positions" className="mt-6 inline-flex items-center gap-2 rounded-full bg-white px-5 py-3 text-sm font-semibold text-slate-950 shadow-sm transition-colors hover:bg-slate-100">
          Explore open roles <ArrowDown size={16}/>
        </a>}
      </>}
    </ShopHeroSlide>
  </header>
}