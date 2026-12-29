import { redirect } from 'next/navigation'

export default async function HrPage({ searchParams }: { searchParams: Promise<{ artifact?: string }> }) {
  const { artifact } = await searchParams
  redirect(`/organization-chart?tab=pending${artifact === 'true' ? '&artifact=true' : ''}`)
}
