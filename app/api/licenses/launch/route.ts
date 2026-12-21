import { launchStatus } from '@/lib/licenses/lifetime-launch.server'

// Intentionally anonymous. The read-only RPC returns inventory totals, never buyer data.
export async function GET() {
  try {
    return Response.json(await launchStatus(), { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return Response.json({ error: 'Launch unavailable' }, { status: 503 })
  }
}