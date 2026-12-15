import 'server-only'
import { NextResponse } from 'next/server'
import { isUserClientKey, requireDelegatedUser } from '@/lib/auth/delegated-user'
import { createClient } from '@/lib/supabase/server'
import { isSameOriginApiRequest } from '@/lib/http/api-proxy-security'

export function reply(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

/** Personal attendance is not a workspace role. Scoped RPCs authorize using auth.uid(). */
export async function attendanceActor(request: Request) {
  const authorization = request.headers.get('authorization')
  if (authorization !== null) return requireDelegatedUser(authorization)
  if (!isSameOriginApiRequest(request)) return { error: reply({ error: 'Forbidden' }, 403) }
  if (!request.headers.get('cookie')) return { error: reply({ error: 'Unauthorized' }, 401) }
  // createClient(true) uses the real cookie session and the configured public anon key.
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!isUserClientKey(key)) return { error: reply({ error: 'Authentication unavailable' }, 503) }
  const supabase = await createClient(true)
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user || user.is_anonymous || user.role !== 'authenticated') return { error: reply({ error: 'Unauthorized' }, 401) }
  return { supabase }
}
