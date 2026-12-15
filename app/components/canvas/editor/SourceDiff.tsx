/** Linear-space exact changed span; does not run a quadratic diff on a whole HTML file. */
export function sourceDifference(a:string,b:string) {
  let start=0,tail=0
  while(start<a.length&&start<b.length&&a[start]===b[start])start++
  while(tail<a.length-start&&tail<b.length-start&&a[a.length-tail-1]===b[b.length-tail-1])tail++
  return {start,removed:a.slice(start,a.length-tail),added:b.slice(start,b.length-tail)}
}
export function SourceDiff({from,to}:{from:string;to:string}) {
  const d=sourceDifference(from,to)
  if(!d.removed&&!d.added)return <p className="text-sm text-muted-foreground">No source changes.</p>
  return <div className="min-w-0 space-y-1 text-xs"><p>Changed span at character {d.start} · −{d.removed.length} / +{d.added.length}</p>
    {d.removed&&<pre aria-label="Removed source" className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded bg-red-500/10 p-2">− {d.removed}</pre>}
    {d.added&&<pre aria-label="Added source" className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded bg-emerald-500/10 p-2">+ {d.added}</pre>}
  </div>
}