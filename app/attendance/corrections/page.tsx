import { redirect } from 'next/navigation'

export default async function Page({ searchParams }: PageProps<'/attendance/corrections'>) {
  const { artifact } = await searchParams
  redirect('/attendance?view=corrections' + (artifact === 'true' ? '&artifact=true' : ''))
}
