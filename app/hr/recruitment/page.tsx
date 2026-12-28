import { redirect } from 'next/navigation'
import { RecruitmentScreen } from './screen'

export default async function RecruitmentPage({searchParams}:{searchParams:Promise<{tab?:string}>}) {
  if ((await searchParams).tab === 'analytics') redirect('/dashboard?tab=recruitment')
  return <RecruitmentScreen />
}