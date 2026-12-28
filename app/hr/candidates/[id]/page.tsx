import { notFound } from 'next/navigation'
import { uuid } from '../../people-contract'
import { RecruitmentScreen } from '../../recruitment/screen'

export default async function CandidatePage({params}:{params:Promise<{id:string}>}) {
  const id=uuid.safeParse((await params).id)
  if (!id.success) notFound()
  return <RecruitmentScreen section="Candidates" candidate={id.data}/>
}