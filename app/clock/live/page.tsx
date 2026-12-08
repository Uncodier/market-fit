import type { Metadata } from 'next'
import { createClient } from '@/lib/supabase/server'
import { ClockLogin } from '../clock-login'
import { LiveClockCard, LiveScan } from './scan'

export const metadata: Metadata = {
  title: 'Live attendance preview', robots: { index: false, follow: false }, referrer: 'no-referrer',
}

export default async function LiveClockPage() {
  const db = await createClient(true)
  const { data: { user }, error } = await db.auth.getUser()
  const signedIn = !error && user && !user.is_anonymous
  return <LiveClockCard signedIn={Boolean(signedIn)}>{signedIn ? <LiveScan key={user.id} /> : <ClockLogin />}</LiveClockCard>
}
