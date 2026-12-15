import { createClient } from '@/lib/supabase/server'
import { uuid } from '../../../contract'
import { hasPeopleDemoCookie } from '../../../../live-request'

const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "sandbox; default-src 'none'" }
export async function GET(req: Request, { params }: { params: Promise<{ employeeId: string; documentId: string }> }) {
  try {
    const { employeeId, documentId } = await params
    const site = new URL(req.url).searchParams.get('site')
    if (![site, employeeId, documentId].every(id => uuid.safeParse(id).success)) return new Response(null, { status: 400, headers })
    if (await hasPeopleDemoCookie()) return new Response(null, { status: 403, headers })
    const db = await createClient(true)
    const { data: auth, error: authError } = await db.auth.getUser()
    if (authError || !auth.user) return new Response(null, { status: 401, headers })
    const { data, error } = await db.rpc('hr_download_pdf', { p_site: site, p_employee: employeeId, p_document: documentId })
    if (error || typeof data !== 'string') return new Response(null, { status: 404, headers })
    return new Response(new Uint8Array(Buffer.from(data, 'base64')), { headers: { ...headers, 'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="document-${documentId}.pdf"` } })
  } catch { return new Response(null, { status: 503, headers }) }
}
