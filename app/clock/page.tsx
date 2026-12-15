import type { Metadata } from "next"
import { createClient } from "@/lib/supabase/server"
import { PersonalClock } from "./personal-clock"

export const metadata: Metadata = { title: "My attendance", robots: { index: false, follow: false }, referrer: "no-referrer" }

export default async function ClockPage() {
  const client = await createClient(true)
  const { data: { user } } = await client.auth.getUser()
  const identity = user?.email?.replace(/^[^@]+/, (local: string) => `${local.slice(0, 1)}•••`) ?? (user?.phone ? `••• ${user.phone.slice(-4)}` : undefined)
  return <PersonalClock key={user?.id ?? "guest"} actorId={user?.is_anonymous ? null : user?.id ?? null} accountLabel={identity} />
}