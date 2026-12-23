import "server-only"
import type { createClient } from "@/lib/supabase/server"
import { userCanOnLocation } from "@/lib/permissions/location-access"
import type { MailContext } from "@/lib/emails/transactional"

// The row has already passed the caller's RLS read. Sending additionally requires edit access.
export async function documentEmailContext(client: Awaited<ReturnType<typeof createClient>>,
  row: { id: string; location_id: string | null }, siteId: string): Promise<MailContext | null> {
  if (client._isDemo || !siteId) return null
  const { data: { user }, error } = await client.auth.getUser()
  if (error || !user || user.is_anonymous || !await userCanOnLocation(client, siteId, row.location_id, "update")) return null
  return { siteId, documentId: row.id, actorId: user.id }
}