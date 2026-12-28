'use client'

import { Button } from '@/app/components/ui/button'
import { ArrowRight, CalendarDays, CheckCircle2, ChevronRight, PenTool, Type } from '@/app/components/ui/icons'
import { Progress } from '@/app/components/ui/progress'
import type { Field } from '@/app/contracts/signing/schema'

type Guide={fields:Field[];active:number;visited:number[];jump:(index:number)=>void}

const labels:Record<Field['type'],string>={
  signature:'Signature',initials:'Initials',date:'Date signed',name:'Full name',company:'Company',title:'Job title',text:'Text',checkbox:'Checkbox',
}

function FieldIcon({type}:{type:Field['type']}) {
  const Icon=type==='signature' || type==='initials'?PenTool:type==='date'?CalendarDays:Type
  return <Icon aria-hidden className="size-4"/>
}

export function FieldMarkers({fields,active,jump,name}:Omit<Guide,'visited'> & {name:string}) {
  return <section className="mt-[4cqw] space-y-3 border-t border-zinc-200 pt-[2.5cqw]" aria-label="Document fields">
    <p className="text-[max(12px,1.8cqw)] font-medium">{name} · Signature preview</p>
    <div className="flex flex-wrap gap-2">
      {fields.map((f,i)=><Button key={i} id={`preview-field-${i}`} type="button" variant="ghost"
        aria-label={`Preview ${labels[f.type]} ${i+1}`} aria-current={active===i?'step':undefined}
        className={`h-auto min-h-12 max-w-full scroll-mt-36 gap-2 rounded-md border px-3 py-2 text-sm font-semibold focus-visible:ring-indigo-500 ${
          active===i?'border-indigo-700 bg-indigo-600 text-white ring-4 ring-indigo-100 hover:bg-indigo-700 hover:text-white':'border-dashed border-indigo-500 bg-indigo-50 text-indigo-900 hover:bg-indigo-100 hover:text-indigo-900'}`}
        onClick={()=>jump(i)}>
        <FieldIcon type={f.type}/>{labels[f.type]}<span className="sr-only">Page {f.page}</span>
      </Button>)}
    </div>
    {active>=0 && <p role="status" className="flex flex-wrap items-center gap-2 text-xs text-zinc-600">
      Field {active+1} of {fields.length} · Preview only
      {fields.length>1 && <Button variant="ghost" size="sm" className="h-8 gap-1 text-indigo-800 hover:bg-indigo-50 hover:text-indigo-900"
        onClick={()=>jump((active+1)%fields.length)}>{active===fields.length-1?'First field':'Next field'}<ArrowRight className="size-3.5"/></Button>}
    </p>}
  </section>
}

export function FieldGuide({fields,active,visited,jump}:Guide) {
  return <div className="space-y-4 text-sm">
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Your fields</h2>
        <span className="text-xs tabular-nums text-muted-foreground" aria-live="polite">{visited.length} of {fields.length} viewed</span>
      </div>
      <Progress aria-label="Fields previewed" value={100*visited.length/fields.length} className="h-1.5"/>
    </div>
    <ol className="space-y-2" aria-label="Field navigation">
      {fields.map((f,i)=><li key={i}>
        <Button type="button" variant="ghost" aria-label={`Go to ${labels[f.type]} ${i+1}`} aria-current={active===i?'step':undefined}
          className={`h-auto w-full justify-start gap-3 rounded-lg border p-3 text-left ${active===i?'border-primary bg-secondary':'bg-card'}`}
          onClick={()=>jump(i)}>
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted"><FieldIcon type={f.type}/></span>
          <span className="min-w-0 flex-1"><span className="block font-medium">{labels[f.type]}</span>
            <span className="block text-xs font-normal text-muted-foreground">Page {f.page}{f.type==='date'?' · Automatic':' · Required'}</span></span>
          {visited.includes(i)?<CheckCircle2 className="size-4 text-emerald-600"/>:<ChevronRight className="size-4 text-muted-foreground"/>}
        </Button>
      </li>)}
    </ol>
    <p className="text-xs leading-relaxed text-muted-foreground">Preview only. Select a field to locate it on the draft. You can’t sign or make payments here.</p>
  </div>
}