import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { Table, TableBody, TableCell, TableHeader, TableRow } from '@/app/components/ui/table'
import { DocumentListHead, DocumentListRow, documentListShellClassName } from '@/app/components/documents/document-list'
import { fieldTypes, initialParties, role, type Field } from '../signing/schema'
import type { Layout } from '../signing/signature-layout'

function signature(index:number) {
  return initialParties(Array(index+1).fill(''))[index].fields[0]
}

type Props={layout:Layout;onChange?:(next:Layout)=>void}

export function RecipientRoles({layout,onChange}:Props) {
  function changeRole(index:number,value:string) {
    const next=role.parse(value)
    onChange?.(layout.map((slot,i)=>i===index ? {role:next,fields:next==='signer'?[signature(i)]:[]} : slot))
  }
  return <section className="space-y-4">
    <h2 className="text-base font-semibold">Recipient roles</h2>
    <p className="text-sm text-muted-foreground">Assign names and email addresses when preparing a contract. Only signers have fields.</p>
    {layout.length ? <div className={documentListShellClassName()}>
      <Table aria-label="Recipient roles">
        <TableHeader><TableRow>
          <DocumentListHead>Recipient</DocumentListHead><DocumentListHead>Role</DocumentListHead>
          <DocumentListHead align="right">Fields</DocumentListHead>
        </TableRow></TableHeader>
        <TableBody>{layout.map((slot,i)=><DocumentListRow key={i} className="cursor-default">
          <TableCell className="font-medium max-sm:px-2">Recipient {i+1}</TableCell>
          <TableCell className="max-sm:px-1">{onChange ? <select aria-label={`Role ${i+1}`} className="w-full max-w-44 rounded border bg-background p-1.5 capitalize" value={slot.role}
            onChange={e=>changeRole(i,e.target.value)}>
            {role.options.map(value=><option key={value} value={value}>{value}</option>)}
          </select> : <span className="capitalize">{slot.role}</span>}</TableCell>
          <TableCell className="text-right max-sm:px-1"><div className="flex flex-wrap items-center justify-end gap-1">
            {slot.fields.length}
            {onChange && <Button size="sm" variant="ghost" aria-label={`Remove recipient ${i+1}`} onClick={()=>onChange(layout.filter((_,k)=>k!==i))}>Remove</Button>}
          </div></TableCell>
        </DocumentListRow>)}</TableBody>
      </Table>
    </div> : <p>Recipients will be defined in each contract.</p>}
    {onChange && <Button size="sm" variant="outline" disabled={layout.length>=12}
      onClick={()=>onChange([...layout,{role:'signer',fields:[signature(layout.length)]}])}>Add recipient role</Button>}
  </section>
}

export function Positions({layout,onChange}:Props) {
  function set(index:number,slot:Layout[number]) {
    onChange?.(layout.map((p,i)=>i===index?slot:p))
  }
  return <section className="min-w-0 space-y-3 text-sm">
    <h2 className="text-base font-semibold">Signing fields</h2>
    {!layout.some(p=>p.role==='signer') ? <p className="text-muted-foreground">Add a signer in Recipients to position fields. Otherwise the contract uses default signing fields.</p>
      : <p className="text-xs text-muted-foreground">Execution sheets · Positions are percentages from the top left.</p>}
    {layout.map((slot,i)=>{
      if (slot.role!=='signer') return null
      const update=(j:number,change:Partial<Field>)=>set(i,{...slot,fields:slot.fields.map((f,k)=>j===k?{...f,...change}:f)})
      return <div className="space-y-3 rounded-lg border p-3" key={i}>
        <h3 className="font-medium">Recipient {i+1} · Signer</h3>
        {slot.fields.map((field,j)=>onChange ? <div key={j} className="grid grid-cols-3 items-end gap-2 text-xs sm:grid-cols-6">
          <label className="col-span-2">Field<select className="block w-full rounded border bg-background p-2" value={field.type}
            onChange={e=>update(j,{type:e.target.value as Field['type']})}>{fieldTypes.map(type=><option key={type}>{type}</option>)}</select></label>
          {(['page','x','y','width','height'] as const).map(key=><label key={key} className="capitalize">{key}
            <Input type="number" value={field[key]} min={key==='page'?1:0} max={key==='page'?Math.ceil(layout.length/6):100}
              onChange={e=>update(j,{[key]:Number(e.target.value)})}/></label>)}
          <Button size="sm" variant="ghost" onClick={()=>set(i,{...slot,fields:slot.fields.filter((_,k)=>j!==k)})}>Remove</Button>
        </div> : <p className="text-xs text-muted-foreground" key={j}>{field.type} · Page {field.page} · X {field.x}% · Y {field.y}% · {field.width}% × {field.height}%</p>)}
        {onChange && <Button size="sm" variant="outline" disabled={slot.fields.length>=12}
          onClick={()=>set(i,{...slot,fields:[...slot.fields,slot.fields.length?{...signature(i),type:'date',x:68,width:24}:signature(i)]})}>Add field</Button>}
      </div>
    })}
  </section>
}