'use client'

import { useEffect, useState } from 'react'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/client'
import { getWorkforceDemo } from '@/lib/demo-data/workforce'
import { demoPayrollObligations } from '@/lib/demo-data/payroll-obligations'
import { Dialog, DialogTrigger, DialogTitle, DialogDescription, DialogBody, DialogHeader, DialogFooter, DialogContent } from '@/app/components/ui/dialog'
import { PayrollRowsSkeleton } from '@/app/payroll/skeletons'
import { Button } from '@/app/components/ui/button'
import { useLocalization } from '@/app/context/LocalizationContext'
import { NavigationLink } from '@/app/components/navigation/NavigationLink'

const msg = 'workforce.payroll.balances.'
const schema = z.array(z.object({run_id:z.string().uuid(),period_start:z.string().date(),kind:z.enum(['wages','withholding','contribution']),due_date:z.string().date().nullable(),currency:z.string().regex(/^[A-Z]{3}$/),outstanding:z.coerce.number().finite().positive()}))

// Read on deliberate open. Do not put restricted balances in the shared persistent SWR cache.
function Balances({siteId, page, onPage}: {siteId:string; page:number; onPage:(page:number)=>void}) {
  const {t,locale} = useLocalization()
  const [result,setResult] = useState<z.infer<typeof schema> | 'error' | null>(null)
  useEffect(() => {
    let current = true
    async function read() {
      try {
        const demo = getWorkforceDemo(siteId)
        if (demo) {
          setResult(schema.parse(page === 0 ? demoPayrollObligations(demo) : []))
          return
        }
        const {data,error} = await createClient().rpc('payroll_open_obligations',{p_site:siteId,p_offset:50*page})
        if (error) throw error
        if (current) setResult(schema.parse(data))
      } catch { if (current) setResult('error') }
    }
    void read(); return () => { current = false }
  }, [siteId,page])
  return <DialogBody>
    {result === 'error' ? <p role="alert">{t(msg+'error')}</p> : !result ? <PayrollRowsSkeleton label={t(msg+'loading')}/> : !result.length ? <p>{t(msg+'empty')}</p> :
      <ul className="divide-y text-sm">{result.map(row=><li className="py-2" key={row.run_id+row.kind}>{t(msg+row.kind)} · {t(msg+'period',{date:row.period_start})} · {new Intl.NumberFormat(locale,{style:'currency',currency:row.currency}).format(row.outstanding)} · {row.due_date?t(msg+'due',{date:row.due_date}):t(msg+'noDue')}</li>)}</ul>}
    {(page>0 || (Array.isArray(result) && result.length===50)) && <div className="mt-3 flex flex-wrap gap-3"><Button type="button" variant="outline" disabled={!page} onClick={()=>onPage(page-1)}>{t('attendance.home.previous')}</Button><Button type="button" variant="outline" disabled={!Array.isArray(result) || result.length !== 50} onClick={()=>onPage(page+1)}>{t('attendance.home.next')}</Button></div>}
  </DialogBody>
}

function ObligationsDialog({siteId}: {siteId:string}) {
  const {t}=useLocalization()
  const [page,setPage] = useState(0), [open,setOpen] = useState(false)
  return <Dialog open={open} onOpenChange={next => {setOpen(next); if (!next) setPage(0)}}>
    <DialogTrigger asChild><Button type="button" variant="outline" className="mt-4">{t(msg+'title')}</Button></DialogTrigger>
    <DialogContent size="lg"><DialogHeader><DialogTitle>{t(msg+'title')}</DialogTitle><DialogDescription>{t(msg+'hint')}</DialogDescription></DialogHeader>
      {open && <Balances key={page} siteId={siteId} page={page} onPage={setPage}/>}
      <DialogFooter><NavigationLink href="/payroll" className="self-center underline">{t(msg+'record')}</NavigationLink></DialogFooter></DialogContent>
  </Dialog>
}

export function PayrollObligations({siteId,actorId}:{siteId:string;actorId:string}) {
  return <ObligationsDialog key={`${siteId}:${actorId}`} siteId={siteId}/>
}
