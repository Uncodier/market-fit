import { notFound } from 'next/navigation'
import { hasPeopleDemoCookie } from '@/app/hr/live-request'
import { siteSlug, type EmployerRoute } from '../../public-data'
import { WithdrawalForm } from '../../withdrawal-form'

export default async function Page({params}:{params:Promise<EmployerRoute>}) {
  const {siteSlug:slug}=await params
  if (!siteSlug.safeParse(slug).success || await hasPeopleDemoCookie()) notFound()
  return <div className="mx-auto w-full max-w-3xl space-y-8 px-4 py-8 md:px-8 md:py-12">
    <h1 className="text-2xl font-semibold">Manage future contact</h1>
    <p>Use the private code from your submission receipt within 30 days. This will not cancel any application.
      If the code expired or was lost, follow the employer’s privacy notice.</p>
    <WithdrawalForm slug={slug}/>
  </div>
}