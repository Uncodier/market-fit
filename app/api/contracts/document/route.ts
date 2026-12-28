import { z } from 'zod'
import { scopeSchema } from '@/app/contracts/model'
import { manage } from '@/app/contracts/signing/manage'

const query = scopeSchema.extend({
  id:z.string().uuid(),revision:z.coerce.number().int().positive(),op:z.enum(['document','partial','final']),
}).strict()
const headers = {
  'Cache-Control':'private, no-store', 'Referrer-Policy':'no-referrer',
  'X-Content-Type-Options':'nosniff', 'X-Frame-Options':'SAMEORIGIN', 'Cross-Origin-Resource-Policy':'same-origin',
}

// Reauthorize every viewer request (including opening the PDF in another tab).
export async function GET(request:Request) {
  const params=new URL(request.url).searchParams
  const parsed=query.safeParse(Object.fromEntries(params))
  if (!parsed.success || params.size!==5) return new Response(null,{status:400,headers})
  const {site,actor,id,revision,op}=parsed.data
  const {data}=await manage({site,actor},{id,revision,op})
  if (!data?.file) return new Response(null,{status:404,headers})
  return new Response(new Uint8Array(Buffer.from(data.file,'base64')),{headers:{...headers,
    'Content-Type':'application/pdf','Content-Disposition':`inline; filename="agreement-${op}.pdf"`,
  }})
}