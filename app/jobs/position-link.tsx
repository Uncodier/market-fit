import Link from 'next/link'
import { ArrowUpRight, MapPin } from '@/app/components/ui/icons'
import type { Job } from './public-data'

export function PositionLink({base,job}:{base:string;job:Pick<Job,'title'|'location'|'slug'|'description'>}) {
  return <Link href={`${base}/${job.slug}`} prefetch={false}
    className="group flex min-w-0 items-center justify-between gap-4 rounded-2xl border border-border/80 bg-card p-5 shadow-sm transition-colors hover:border-foreground/35 focus-visible:ring-2 focus-visible:ring-ring sm:p-6">
    <div className="min-w-0 space-y-2 [overflow-wrap:anywhere]">
      <h3 className="text-lg font-bold leading-snug tracking-tight sm:text-xl">{job.title}</h3>
      {job.location && <p className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
        <MapPin size={16}/><span>{job.location}</span>
      </p>}
      <p aria-hidden="true" className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">{job.description.trim().split('\n')[0]}</p>
    </div>
    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-muted transition-colors group-hover:bg-foreground group-hover:text-background">
      <ArrowUpRight size={20}/>
    </span>
  </Link>
}