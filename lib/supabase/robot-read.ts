/** Optional query-local plan hint. RLS checks both the parent and site even when
 * this is supplied. Demo clients have no PostgREST transport. */
export function hintRobotRead(query: { setHeader?: (key: string, value: string) => unknown }, instanceId: string) {
  if (/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(instanceId)) {
    query.setHeader?.('x-robot-instance', instanceId)
  }
}