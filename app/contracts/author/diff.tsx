import { variables, type Suggestion } from './schema'

type Edit = { kind:'same'|'remove'|'add'; value:string }

/** Keep line endings so a missing blank line or trailing newline is visible.
 * Cap quadratic comparison work on very fragmented documents. */
export function lineDiff(before:string, after:string) {
  const a:string[] = before.match(/[^\n]*\n|[^\n]+$/g) || []
  const b:string[] = after.match(/[^\n]*\n|[^\n]+$/g) || []
  const edits:Edit[] = []
  function append(kind:Edit['kind'],value:string) {
    if (!value) return
    const last = edits[edits.length-1]
    if (last?.kind===kind) last.value+=value
    else edits.push({kind,value})
  }
  let start = 0
  while (start<a.length && a[start]===b[start]) start++
  append('same',a.slice(0,start).join(''))
  let n = a.length, m = b.length
  while (n>start && m>start && a[n-1]===b[m-1]) { n--; m-- }
  const width = m-start+1, height = n-start+1
  if (width*height>250000) {
    append('remove',a.slice(start,n).join(''))
    append('add',b.slice(start,m).join(''))
  } else {
    const lengths = new Uint16Array(width*height)
    const at = (i:number,j:number) => (i-start)*width+j-start
    for (let i=n-1;i>=start;i--) for (let j=m-1;j>=start;j--) {
      lengths[at(i,j)] = a[i]===b[j] ? 1+lengths[at(i+1,j+1)] : Math.max(lengths[at(i+1,j)],lengths[at(i,j+1)])
    }
    let i=start, j=start
    while (i<n || j<m) {
      if (i<n && j<m && a[i]===b[j]) { append('same',a[i++]); j++ }
      else if (j===m || (i<n && lengths[at(i+1,j)]>=lengths[at(i,j+1)])) append('remove',a[i++])
      else append('add',b[j++])
    }
  }
  append('same',a.slice(n).join(''))
  return edits
}

function Notes({label,items}:{label:string;items:string[]}) {
  if (!items.length) return null
  return <div><h4 className="font-medium">{label}</h4>
    <ul className="list-disc pl-5">{items.map((note,i) => <li key={i}>{note}</li>)}</ul></div>
}

export function Comparison({before,after,review,label='Proposed changes'}:{before:string;after:string;review?:Suggestion;label?:string}) {
  return <div className="space-y-3 [overflow-wrap:anywhere]">
    {review && <>
      <p>{review.summary}</p>
      {review.quoteTotal && <p>Verified quotation total · {review.quoteTotal} (not generated)</p>}
      <Notes label="Obligations" items={review.obligations}/>
      <Notes label="Inconsistencies & risks" items={review.inconsistencies}/>
      <Notes label="Suggested fields & missing information" items={review.fields}/>
    </>}
    {before!==after ? <>
      <p className="text-xs text-muted-foreground">− Removed · + Added · Unmarked text stays the same</p>
      <div className="max-h-80 overflow-auto whitespace-pre-wrap rounded border p-2" aria-label={label} role="region" tabIndex={0}>
        {lineDiff(before,after).map(({kind,value},i) => kind==='same' ? <span key={i}>{value}</span>
          : kind==='remove' ? <del key={i} className="block bg-red-500/15">− {value}</del>
            : <ins key={i} className="block bg-emerald-500/15">+ {value}</ins>)}
      </div>
    </> : <p>No changes proposed.</p>}
    <Notes label="Unresolved variables" items={variables(after)}/>
  </div>
}