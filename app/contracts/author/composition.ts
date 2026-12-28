import type { ClauseLink, Item, Snapshot } from './schema'

export function pin(clause:Item,required=true):ClauseLink {
  if (clause.kind!=='clause' || clause.status!=='approved') throw Error('Choose an approved clause.')
  const {id,title,revision,body}=clause
  return {id,title,revision,body,required,custom:null}
}

export function compose({body,clauses}:Pick<Snapshot,'body'|'clauses'>,excluded:readonly string[]=[]) {
  const sections=(clauses ?? []).filter(c=>c.required || !excluded.includes(c.id)).map(c=>c.custom ?? c.body)
  return [body,...sections].filter(Boolean).join('\n\n')
}