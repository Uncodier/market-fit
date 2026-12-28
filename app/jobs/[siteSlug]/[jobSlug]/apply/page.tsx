import { notFound } from 'next/navigation'
import { Application } from '../../../application'
import { loadJob, type JobRoute } from '../../../public-data'

export default async function Page({ params }: { params: Promise<JobRoute> }) {
  const { employer, job } = await loadJob(await params)
  if (!job.open) notFound()
  return <Application employer={employer} job={job} />
}