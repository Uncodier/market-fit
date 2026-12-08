import { redirect } from 'next/navigation'

export default async function Page({ searchParams }: PageProps<'/attendance/open-shifts'>) {
  const { artifact } = await searchParams
  redirect('/attendance?view=shifts' + (artifact === 'true' ? '&artifact=true' : ''))
}
