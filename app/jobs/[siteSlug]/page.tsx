import { EmployerListing } from '../employer-listing'
import { loadEmployer, type EmployerRoute } from '../public-data'
import { PortalHero } from '../portal-hero'

export default async function Page({ params }: { params: Promise<EmployerRoute> }) {
  const employer = await loadEmployer((await params).siteSlug)
  return <>
    <PortalHero employer={employer} hasOpenings={employer.jobs.some(job=>job.open)}/>
    <div className="mx-auto max-w-7xl px-4 pb-14 md:px-8 md:pb-20">
      <EmployerListing key={employer.revision} employer={employer}/>
    </div>
  </>
}