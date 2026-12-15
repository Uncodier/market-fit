"use client"

import { useState } from "react"
import useSWR from "swr"
import { z } from "zod"
import { createClient } from "@/lib/supabase/client"
import { getAttendanceReceipts } from "@/app/attendance/clock-actions"
import { CorrectionRequest } from "./request-correction"
import { RemoteCheckout } from "./remote/remote-checkout"

import { CustomSelect } from '@/app/components/ui/custom-select'
import { Label } from '@/app/components/ui/label'
import { ClockSkeleton } from './clock-skeleton'
import { useClockText } from './clock-presentation'

export function MyAttendanceSites({ actorId }: { actorId: string }) {
  const { text, stateLabel } = useClockText()
  const [selected,setSelected] = useState("")
  const sites = useSWR(["attendance-my-profiles",actorId], async () => {
    const {data,error}=await createClient().rpc('attendance_my_sites')
    if(error)throw new Error('Could not read enrollment')
    return z.array(z.object({id:z.string(),site_id:z.string(),site_name:z.string(),display_name:z.string(),enrollment_state:z.string(),location_id:z.string().nullable()})).parse(data)
  })
  const profile=sites.data?.find(p=>p.id===selected)??sites.data?.[0]
  const history=useSWR(profile?.enrollment_state==='active'?['clock-receipts',actorId,profile.site_id]:null,()=>getAttendanceReceipts({siteId:profile!.site_id}))
  return <div className="grid min-w-0 gap-4">
    <p className="rounded-md bg-muted/50 p-3 leading-relaxed">{text('scan')}</p>
    {sites.error ? <p role="alert">{text('profileError')}</p> : !sites.data ? <ClockSkeleton label={text('loading')} /> : !profile ? <p className="text-muted-foreground">{text('profilesEmpty')}</p> : <>
      <div className="grid gap-2"><Label htmlFor="clock-employment">{text('profile')}</Label>
        <CustomSelect id="clock-employment" className="appearance-none" value={profile.id} onChange={e=>setSelected(e.target.value)}>{sites.data?.map(p=><option key={p.id} value={p.id}>{p.site_name} · {p.display_name}</option>)}</CustomSelect>
        <p className="text-xs text-muted-foreground">{text('enrollment')}: {stateLabel(profile.enrollment_state)}</p>
      </div>
      {profile.enrollment_state==='active' && <>
        <RemoteCheckout key={`remote:${profile.id}`} actorId={actorId} siteId={profile.site_id} onRecorded={()=>void history.mutate()} />
        <CorrectionRequest key={profile.id} actorId={actorId} siteId={profile.site_id} locationId={profile.location_id} receipts={history.data?.data ?? []} historyState={history.error || history.data?.error ? 'error' : history.isLoading ? 'loading' : 'ready'} />
      </>}
    </>}
  </div>
}
