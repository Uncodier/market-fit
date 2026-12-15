import { useState } from 'react'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/client'
import useSWR from 'swr'
import { Skeleton } from '@/app/components/ui/skeleton'
import { Button } from '@/app/components/ui/button'
import { useTimesheetCopy } from './presentation'

export function Picker({ siteId, actorId, kind, value, change }: {
  siteId: string; actorId: string; kind: 'Employee' | 'Branch'; value: string; change: (v: string) => void
}) {
  const { text } = useTimesheetCopy()
  const [page, setPage] = useState(0)
  const list = useSWR(['timesheet-options',actorId,siteId,kind,page], async () => {
    const employee = kind === 'Employee', label = employee ? 'display_name' : 'name'
    const { data, error } = await createClient().from(employee ? 'attendance_employees' : 'locations')
      .select(`id,label:${label}`).eq('site_id',siteId).order(label).order('id').range(page*50,page*50+50)
    if (error) throw new Error('Options unavailable')
    return z.array(z.object({ id:z.string().uuid(), label:z.string() })).parse(data)
  })
  const move = (n:number) => { change(''); setPage(n) }
  if (!list.data && !list.error) return <div role="status" aria-busy="true" className="space-y-1">
    <span>{text(kind === 'Employee' ? 'employee' : 'branch')}</span><span className="sr-only">{text('loading')}</span><Skeleton className="h-11 w-full motion-reduce:animate-none" />
  </div>
  return <div className="min-w-0"><label>{text(kind === 'Employee' ? 'employee' : 'branch')}<select disabled={!!list.error} className="block h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-base md:text-sm" value={value} onChange={e=>change(e.target.value)}>
    <option value="">{text(kind === 'Employee' ? 'pickEmployee' : 'pickBranch')}</option>{list.data?.slice(0,50).map(v=><option key={v.id} value={v.id}>{v.label}</option>)}</select></label>
    {list.error && <span role="alert">{text('optionsError')} <Button variant="outline" size="sm" onClick={() => void list.mutate()}>{text('retry')}</Button></span>}
    {page>0 && <Button variant="ghost" onClick={()=>move(page-1)}>{text(kind === 'Employee' ? 'prevEmployee' : 'prevBranch')}</Button>}
    {(list.data?.length ?? 0)>50 && <Button variant="ghost" onClick={()=>move(page+1)}>{text(kind === 'Employee' ? 'moreEmployee' : 'moreBranch')}</Button>}</div>
}
