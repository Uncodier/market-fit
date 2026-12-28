import { notFound } from 'next/navigation'
import { Application } from '../../application'
import { loadEmployer, type EmployerRoute } from '../../public-data'

export default async function Page({ params }: { params: Promise<EmployerRoute> }) {
  const employer = await loadEmployer((await params).siteSlug)
  if (!employer.talent) notFound()
  return <Application employer={employer} />
}