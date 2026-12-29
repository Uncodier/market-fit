import { useEffect, useState } from 'react'
import { listInstanceMembers, type InstanceMember } from '@/lib/robots/instance-members'
import { Button } from '@/app/components/ui/button'
import { useUserData } from '@/app/hooks/use-user-data'
import { RecordMemberAvatar } from '@/app/records/components/RecordMemberAvatar'
import { SelectorListSkeleton } from '@/app/components/ui/selector-list-skeleton'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/app/components/ui/alert-dialog'

export function MemberMentionOptions({ instanceId, viewerId, query, onSelect }: {
  instanceId: string; viewerId?: string; query: string; onSelect: (member: InstanceMember) => void
}) {
  const [members, setMembers] = useState<InstanceMember[]>()
  const [failed, setFailed] = useState(false)
  const [pending, setPending] = useState<InstanceMember | null>(null)
  useEffect(() => {
    let live = true
    listInstanceMembers(instanceId).then(rows => { if (live) setMembers(rows) }, () => { if (live) setFailed(true) })
    return () => { live = false }
  }, [instanceId])
  const matches = members?.filter(row => row.userId !== viewerId && row.name.toLowerCase().includes(query.toLowerCase())) ?? []
  const visible = matches.slice(0, 8)
  const { userData } = useUserData(visible.map(member => member.userId))
  return <section aria-label="Workspace members" className="border-b p-1">
    <p className="px-2 py-1 text-xs font-medium text-muted-foreground">Workspace members</p>
    {visible.map(member => <Button type="button" variant="ghost" key={member.userId}
      disabled={!member.hasAccess && !member.canManage} className="flex h-auto w-full justify-start gap-2 whitespace-normal px-2 py-2 text-left"
      onClick={() => member.hasAccess ? onSelect(member) : setPending(member)}>
      <span className="flex w-full min-w-0 items-center justify-start gap-2 text-left">
        <RecordMemberAvatar name={member.name} src={userData[member.userId]?.avatar_url} decorative />
        <span className="min-w-0 break-words whitespace-normal">
          {member.name}{matches.some(other => other.userId !== member.userId && other.name === member.name) &&
            <span className="ml-1 text-xs text-muted-foreground">{member.userId.slice(0, 8)}</span>}
          {!member.hasAccess && <span className="block text-xs text-muted-foreground">No instance access</span>}
        </span>
      </span>
    </Button>)}
    {!members && !failed && <SelectorListSkeleton kind="member" />}
    {(failed || (members && matches.length === 0)) && <p className="px-2 py-1 text-xs text-muted-foreground" role="status">
      {failed ? 'Could not load members.' : 'No matching members.'}
    </p>}
    <AlertDialog open={Boolean(pending)} onOpenChange={open => { if (!open) setPending(null) }}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>Extend instance access?</AlertDialogTitle>
          <AlertDialogDescription>{pending?.name} cannot currently open this instance. Sending this mention will give them access to the instance and its conversation, and notify them.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel type="button">Cancel</AlertDialogCancel>
          <AlertDialogAction type="button" onClick={() => { if (pending) onSelect(pending) }}>Grant access on send</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </section>
}