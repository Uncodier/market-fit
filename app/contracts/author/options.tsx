import type { Item } from './schema'

export function ClauseOptions({item,excluded,onChange}:{item:Item;excluded:string[];onChange:(ids:string[])=>void}) {
  if (!item.clauses?.length) return null
  return <fieldset className="min-w-0 space-y-2 text-sm">
    <legend className="mb-2 font-medium">Included clauses</legend>
    {item.clauses.map(c=><label key={c.id} className="flex items-start gap-2 [overflow-wrap:anywhere]">
      <input className="mt-1" type="checkbox" disabled={c.required} checked={c.required || !excluded.includes(c.id)}
        onChange={e=>onChange(e.target.checked?excluded.filter(id=>id!==c.id):[...excluded,c.id])}/>
      <span>{c.title} · v{c.revision} · {c.required?'Required':'Optional'}{c.custom!==null && ' · Customized'}</span>
    </label>)}
  </fieldset>
}