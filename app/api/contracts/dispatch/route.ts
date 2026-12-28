import { timingSafeEqual } from 'node:crypto'
import { processEnvelope } from '@/app/contracts/signing/gateway'

export const maxDuration=180

/** No tenant, document ID, recipient or message can be selected by the scheduler. */
export async function GET(request:Request) {
  const key=process.env.CRON_SECRET
  const given=Buffer.from(request.headers.get('authorization') || '')
  const expected=Buffer.from(`Bearer ${key}`)
  if (!key || key.length<32 || given.length!==expected.length || !timingSafeEqual(given,expected)) return new Response(null,{status:403})
  if (new URL(request.url).search || request.headers.has('cookie') || request.body) return new Response(null,{status:400})
  try {return Response.json(await processEnvelope(null),{headers:{'Cache-Control':'no-store'}})}
  catch {return Response.json({error:'Signing queue unavailable'},{status:503})}
}