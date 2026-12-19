import { isWorkerDispatchAuthorized } from '@/lib/auth/worker-dispatch'
import { recoverDirectLicenseInvites } from '@/lib/licenses/direct-license-invite.server'

// No public resend/lookup endpoint. Explicit worker authorization before a
// bounded sweep of database-selected, already-settled purchases only.
export async function POST(request: Request) {
  const respond = (status: number) => new Response(null, { status, headers: { 'Cache-Control': 'private, no-store' } })
  if (!isWorkerDispatchAuthorized(request)) return respond(401)
  if (request.body !== null || new URL(request.url).search) return respond(400)
  try {
    await recoverDirectLicenseInvites()
    return respond(204)
  } catch { return respond(503) }
}