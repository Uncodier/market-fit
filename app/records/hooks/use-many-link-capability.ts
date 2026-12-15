import { useEffect, useMemo, useState } from "react"
import { getManyLinkCapability } from "../actions"

/** Check once per authoring session, not once for each expanded field. */
export function useManyLinkCapability(open: boolean) {
  const session = useMemo(() => ({ open }), [open])
  const [probe, setProbe] = useState<{ session: typeof session; ready: boolean } | null>(null)
  useEffect(() => {
    let active = true
    if (session.open) {
      void getManyLinkCapability().then(result => {
        if (active) setProbe({ session, ready: result === true })
      }, () => { if (active) setProbe({ session, ready: false }) })
    }
    return () => { active = false }
  }, [session])
  return probe?.session === session ? probe.ready : null
}