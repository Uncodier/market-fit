import { z } from 'zod'
import { field, initialParties, role } from './schema'

// A reusable position has no identity, mailbox, answer or billing authority.
export const layoutSchema=z.array(z.object({role,fields:z.array(field).max(12)}).strict()).max(12).refine(slots=>{
  if (!slots.length) return true
  const fields=slots.flatMap(slot=>slot.fields)
  const count=fields.filter(f=>f.type==='signature').length
  return count>0 && count<=16 && slots.every(slot=>slot.role==='signer' ? slot.fields.some(f=>f.type==='signature') : !slot.fields.length) &&
    fields.every((f,i)=>f.page<=Math.ceil(slots.length/6) && f.width>=13 && f.height>=4 &&
      !fields.slice(0,i).some(g=>g.page===f.page && f.x<g.x+g.width && g.x<f.x+f.width && f.y<g.y+g.height && g.y<f.y+f.height))
},'Check signature fields, page numbers and overlapping positions.')
export type Layout=z.infer<typeof layoutSchema>

export function partiesFor(names:string[],layout?:Layout) {
  const parsed=layoutSchema.safeParse(layout)
  const defaults=initialParties(names)
  if (!parsed.success || !parsed.data.length || parsed.data.length!==names.length) return defaults
  return defaults.map((party,i)=>({...party,...parsed.data[i]}))
}