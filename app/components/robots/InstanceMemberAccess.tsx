"use client"

import { useEffect, useRef, useState } from 'react'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import { listInstanceMembers, setInstanceMemberAccess, type InstanceMember } from '@/lib/robots/instance-members'

// Mounted only while editing a specific instance; callers key by actor and instance.
export function InstanceMemberAccess({ instanceId }: { instanceId: string }) {
  const [members, setMembers] = useState<InstanceMember[] | null>(null)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('')
  const [revision, reload] = useState(0)
  const [pending, setPending] = useState<string | null>(null)
  const locked = useRef(false)

  useEffect(() => {
    let current = true
    listInstanceMembers(instanceId).then(rows => { if (current) setMembers(rows) })
      .catch(() => { if (current) setError('Could not load the access list.') })
    return () => { current = false }
  }, [instanceId, revision])

  async function toggle(member: InstanceMember) {
    if (locked.current || !member.canManage) return
    locked.current = true
    setPending(member.userId)
    setError('')
    try {
      await setInstanceMemberAccess(instanceId, member.userId, !member.explicitAccess)
    } catch {
      setError('The access change could not be confirmed. Check the current list before trying again.')
    } finally {
      // Never optimistically report a grant/revocation. Inherited access may have changed as well.
      setMembers(null)
      reload(value => value + 1)
      setPending(null)
      locked.current = false
    }
  }

  const visible = members?.filter(m => (m.hasAccess || m.explicitAccess || m.canManage) && m.name.toLowerCase().includes(filter.trim().toLowerCase()))
  const names = new Set<string>(), duplicateNames = new Set<string>()
  for (const m of visible ?? []) {
    if (names.has(m.name)) duplicateNames.add(m.name)
    names.add(m.name)
  }
  const label = (m: InstanceMember) => duplicateNames.has(m.name) ? `${m.name} (${m.userId.slice(0, 8)})` : m.name
  return <section aria-label="Allowed members" className="mt-5 space-y-2 border-t pt-4">
    <h3 className="text-sm font-medium">Allowed members</h3>
    <p className="text-xs text-muted-foreground">Instance grants apply only here. You cannot remove inherited access here.</p>
    {members?.some(m => m.canManage) && <p className="text-xs text-muted-foreground">Access changes take effect immediately.</p>}
    {error && <div role="alert" className="text-xs text-destructive">{error} {!members && <Button type="button" variant="ghost" size="sm" onClick={() => { setError(''); reload(n => n + 1) }}>Reload list</Button>}</div>}
    {!members && !error && <p role="status" className="text-xs text-muted-foreground">Loading members…</p>}
    {members && <>
      <Input aria-label="Filter team members" placeholder="Filter team members" value={filter} onChange={e => setFilter(e.target.value)} />
      <ul aria-label="Instance access" className="max-h-48 divide-y overflow-y-auto">
        {visible?.map(member => <li key={member.userId} className="flex items-center justify-between gap-3 py-2 text-sm">
          <div className="min-w-0"><span className="block break-words">{label(member)}</span>
            <span className="text-xs text-muted-foreground">{member.explicitAccess ? 'Instance grant' : member.hasAccess ? 'Inherited access' : 'No instance access'}</span></div>
          {member.canManage && (member.explicitAccess || !member.hasAccess) && <Button type="button" variant="outline" size="sm"
            aria-label={`${member.explicitAccess ? 'Remove grant for' : 'Grant access to'} ${label(member)}`} disabled={pending !== null} onClick={() => void toggle(member)}>
            {pending === member.userId ? 'Saving…' : member.explicitAccess ? 'Remove grant' : 'Grant access'}
          </Button>}
        </li>)}
      </ul>
      {!visible?.length && <p className="text-xs text-muted-foreground">No matching members.</p>}
    </>}
  </section>
}