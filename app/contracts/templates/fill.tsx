import { useState } from 'react'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { variables } from '../author/schema'
import { amount, unavailable, type ContractDetail, type Scope } from '../model'
import { loadValues } from './values'
import { fillVariables } from './variables'

type Props={source:Scope;lead:string;plan:string;deal?:string|null;body:string;onChange:(body:string)=>void;row?:ContractDetail}

export function FillVariables({source,lead,plan,deal,body,onChange,row}:Props) {
  const [employee,setEmployee]=useState('')
  const [values,setValues]=useState<Record<string,string>>({})
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const tokens=variables(body)
  const visible=tokens.slice(0,40)
  const filled=fillVariables(body,Object.fromEntries(visible.map(token=>[token,values[token] ?? ''])))
  async function suggest() {
    setBusy(true);setError('')
    try {
      const result=await loadValues(source,{lead,plan:plan||undefined,deal:deal||undefined,employee:employee||undefined})
      if (!result.data) return setError(result.error || unavailable)
      const next={...result.data}
      if (row?.terms && row.quotation_id) {
        next['{{quotation.total}}']=amount(row.terms)
        next['{{quotation.items}}']=row.terms.lines?.map(line=>`${line.quantity} × ${line.name || 'Item'}`).join('; ') || ''
      }
      if (row?.terms && row.subscription_id) next['{{subscription.amount}}']=amount(row.terms)
      setValues(current=>({...next,...current}))
      if (!tokens.some(token=>next[token])) setError('No matching values. Enter them manually or save a linked draft first.')
    } catch {setError(unavailable)} finally {setBusy(false)}
  }
  if (!tokens.length) return null
  return <fieldset disabled={busy} className="min-w-0 space-y-3 rounded-lg border p-3">
    <legend className="px-1 font-medium">Template variables</legend>
    {tokens.some(t=>t.startsWith('{{employee.')) && <label className="block">Employee number (optional)<Input value={employee} maxLength={100}
      onChange={event=>{setEmployee(event.target.value);setValues({})}}/></label>}
    <Button size="sm" variant="outline" disabled={!lead} onClick={suggest}>Load linked values</Button>
    <p className="text-xs text-muted-foreground">Review before applying. Amounts are available from saved linked drafts. Inserting text does not change billing.</p>
    <div className="grid max-h-64 gap-3 overflow-auto sm:grid-cols-2">{visible.map(token=><label key={token} className="min-w-0 break-all">{token}
      <Input maxLength={2000} value={values[token] || ''} onChange={e=>setValues({...values,[token]:e.target.value})}/></label>)}</div>
    {tokens.length>40 && <p>Apply this group to continue with the remaining variables.</p>}
    {error && <p role="alert">{error}</p>}
    {filled.length>30000 && <p role="alert">Shorten the values to fit the document limit.</p>}
    <Button size="sm" disabled={body===filled || filled.length>30000} onClick={()=>onChange(filled)}>Apply values</Button>
  </fieldset>
}