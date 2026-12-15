/** The timeline owns ordinary turn messages. A new conversation has no timeline
 * yet, so keep a reconciled pause and its destination together in this view. */
export function OriginalTurnNotice({ phase, foundInstance }: { phase?: string; foundInstance?: string }) {
  if (!foundInstance && phase !== 'unconfirmed') return null
  return <div className="my-3 text-sm">
    {phase === 'unconfirmed' && <p role="status">The status of the original turn could not be confirmed. Check the conversation for updates.</p>}
    {phase === 'paused' && <p role="status">The original turn was paused. Open the conversation for details.</p>}
    {foundInstance && <a className="underline" href={`/robots?instance=${encodeURIComponent(foundInstance)}`}>Open conversation</a>}
  </div>
}
