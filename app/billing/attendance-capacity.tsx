"use client"

import { useRef, useState } from "react"
import useSWR from "swr"
import { z } from "zod"
import { createClient } from "@/lib/supabase/client"
import { NavigationLink } from "@/app/components/navigation/NavigationLink"
import { Skeleton } from "@/app/components/ui/skeleton"
import { Button } from "@/app/components/ui/button"

const count = z.number().int().nonnegative()
const summary = z.object({ included: count, active: count, additional: count, authorizedAdditional: count })

export function AttendanceCapacity({ siteId, actorId }: { siteId: string; actorId: string }) {
  const [open,setOpen] = useState(false)
  const [note,setNote]=useState(''),[saving,setSaving]=useState(false)
  const key=useRef<string|null>(null)
  const { data,error,isLoading } = useSWR(open ? ['attendance-billing',actorId,siteId] : null, async () => {
    const result = await createClient().rpc('attendance_capacity_summary',{p_site_id:siteId})
    if(result.error) throw new Error('Unavailable')
    return summary.parse(result.data)
  })
  return <details className="my-4 rounded-lg border p-4" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary className="cursor-pointer font-semibold">Employee attendance allowance</summary>
    {error ? <p role="alert">Could not verify the site allowance.</p> : isLoading ? <div role="status" aria-label="Loading employee attendance allowance" aria-busy="true" className="grid gap-2 pt-3 motion-reduce:[&_.animate-pulse]:animate-none"><Skeleton className="h-4 w-2/3"/><Skeleton className="h-4 w-4/5"/><Skeleton className="h-8 w-40 max-w-full"/></div> : data && <div className="grid gap-2 pt-3">
      <p>Included: {data.included} · Active attendance-only employees: {data.active} · Additional: {data.additional}</p>
      <p>Authorized additional capacity: {data.authorizedAdditional}. Estimated monthly add-on at USD 1 per additional employee: USD {data.additional}. This preview does not create a charge.</p>
      <NavigationLink className="underline" href="/hr">Manage employee capacity in Human resources</NavigationLink>
      <Button type="button" variant="outline" disabled={saving} onClick={async()=>{
        setSaving(true);setNote('')
        try {
          key.current ??= crypto.randomUUID()
          const r=await createClient().rpc('attendance_measure_billing',{p_site_id:siteId,p_request_id:key.current})
          const snapshot=summary.extend({id:z.string().uuid(),measuredAt:z.string().datetime({offset:true})}).safeParse(r.data)
          if(r.error||!snapshot.success)throw new Error('Unavailable')
          setNote(`Measurement ${snapshot.data.id}: ${snapshot.data.additional} additional employees at ${snapshot.data.measuredAt}. No charge created.`);key.current=null
        } catch {setNote('Could not confirm the measurement. Retry to check the same request.')}finally{setSaving(false)}
      }}>Record current usage for reconciliation</Button>
      {note && <p role="status">{note}</p>}
    </div>}
  </details>
}