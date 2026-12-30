import Link from 'next/link'
import { EmployerListing } from '@/app/jobs/employer-listing'
import { employerSettingsHref } from './destinations'
import type { Workspace } from './model'

export function JobsPreview({data}:{data:Workspace}) {
  if (!data.portal) return <p>Save the employer profile in <Link className="underline" href={employerSettingsHref}>Settings → Human resources</Link> to preview it.</p>
  const jobs=data.jobs.filter(j=>j.active && j.state==='Open').map(({title,location,slug,description})=>
    ({title,location,slug,description,open:true}))
  return <EmployerListing preview employer={{...data.portal,jobs}}/>
}