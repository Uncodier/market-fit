'use client'

import {useState} from 'react'
import { ConfirmAction } from '../components/confirm-action'
import {z} from 'zod'
import {Button} from '@/app/components/ui/button'
import {Input} from '@/app/components/ui/input'
import {createClient} from '@/lib/supabase/client'

import { TimesheetSection, useTimesheetCopy } from './presentation'

const result = z.object({approvedDays:z.number(),pendingAdjustmentDays:z.number(),reviewEmployees:z.number(),
  checkedEmployees:z.number(),next:z.string().uuid().nullable()})

export function OrdinaryWeek({siteId,onQueued}:{siteId:string;onQueued:()=>void}) {
  const {text} = useTimesheetCopy()
  const [week,setWeek]=useState(''), [after,setAfter]=useState<string|null>(null)
  const [note,say]=useState<z.infer<typeof result> | 'error' | null>(null), [busy,wait]=useState(false)
  async function validate() {
    wait(true)
    try {
      const r=await createClient().rpc('attendance_validate_ordinary_week',{p_site:siteId,p_start:week,p_after:after})
      if(r.error) throw r.error
      const v=result.parse(r.data)
      setAfter(v.next)
      say(v)
      if(v.pendingAdjustmentDays>0) onQueued()
    } catch {say('error')} finally {wait(false)}
  }
  return <TimesheetSection id="ordinary-week" title={text('ordinary')} description={text('ordinaryHint')}>
    <label>{text('weekStart')}<Input type="date" disabled={busy} value={week} onChange={e=>{setWeek(e.target.value);setAfter(null);say(null)}}/></label>
    <div><ConfirmAction label={text(after ? 'nextGroup' : 'validate')} description={`${week} · ${text('ordinaryHint')}`} onConfirm={validate}
      trigger={<Button size="sm" className="whitespace-normal" disabled={busy||!week}>{text(after ? 'nextGroup' : 'validate')}</Button>} /></div>
    {note && <p role={note === 'error' ? 'alert' : 'status'}>{note === 'error' ? text('ordinaryError') : <>
      {text('ordinaryResult', {checkedEmployees:note.checkedEmployees, approvedDays:note.approvedDays,
        pendingAdjustmentDays:note.pendingAdjustmentDays, reviewEmployees:note.reviewEmployees})} {text(note.next ? 'continue' : 'end')}
    </>}</p>}
  </TimesheetSection>
}
