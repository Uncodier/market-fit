import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useToast } from '@/app/components/ui/use-toast'
import {
  cancelPendingWork,
  readQueueBlocker,
  sendPendingWorkNow,
  updatePendingWork,
  type PendingWorkRow,
} from './pending-work'

export function usePendingWork(instanceId: string | undefined, siteId: string | undefined, actor: string | undefined,
  refreshHistory: () => Promise<void>) {
  const { toast } = useToast()
  const [items, setItems] = useState<PendingWorkRow[]>([])
  const [sendingId, setSendingId] = useState<string | null>(null)
  const scope = useMemo(() => ({ instanceId, siteId, actor }), [instanceId, siteId, actor])
  const [visibleScope, setVisibleScope] = useState(scope)
  if (scope !== visibleScope) {
    setVisibleScope(scope)
    setItems([])
    setSendingId(null)
  }
  const current = useRef<typeof scope | null>(scope)
  const version = useRef(0)
  const sending = useRef(false)
  useLayoutEffect(() => {
    current.current = scope
    sending.current = false
    return () => { current.current = null }
  }, [scope])

  const loadPendingWork = useCallback(async () => {
    if (!instanceId || !siteId || !actor || scope !== current.current) return
    const request = ++version.current
    const supabase = createClient()
    const { data, error } = await supabase
      .from('instance_pending_work')
      .select('id, instance_id, site_id, user_id, message, activity, status, created_at')
      .eq('instance_id', instanceId)
      .eq('site_id', siteId)
      .eq('user_id', actor)
      .in('status', ['pending', 'claimed'])
      .order('created_at', { ascending: true })

    if (scope !== current.current || request !== version.current) return
    if (error) {
      console.error('Failed to load pending work:', error)
      return false
    }

    setItems((data || []) as PendingWorkRow[])
  }, [instanceId, siteId, actor, scope])

  useEffect(() => {
    void Promise.resolve().then(loadPendingWork)
  }, [loadPendingWork])

  useEffect(() => {
    if (!instanceId || !actor || !siteId) return

    const supabase = createClient()
    const channel = supabase
      .channel(`instance_pending_work_${instanceId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'instance_pending_work',
          filter: `instance_id=eq.${instanceId}`,
        },
        () => {
          void loadPendingWork()
        }
      )
      .subscribe()

    return () => {
      void supabase.removeChannel(channel)
    }
  }, [instanceId, actor, siteId, loadPendingWork])

  const removePending = useCallback(async (pendingId: string) => {
    if (!items.some(row => row.id === pendingId && row.status === 'pending')) return
    setItems((current) => current.filter((item) => item.id !== pendingId))
    const ok = await cancelPendingWork(pendingId)
    if (!ok) {
      await loadPendingWork()
      toast({
        title: 'Error',
        description: 'Failed to remove the pending command.',
        variant: 'destructive',
      })
    }
  }, [items, loadPendingWork, toast])

  const editPending = useCallback(async (pendingId: string, message: string) => {
    if (!items.some(row => row.id === pendingId && row.status === 'pending')) return
    setItems((current) => current.map((item) => item.id === pendingId ? { ...item, message } : item))
    const ok = await updatePendingWork(pendingId, message)
    if (!ok) {
      await loadPendingWork()
      toast({
        title: 'Error',
        description: 'Failed to update the pending command.',
        variant: 'destructive',
      })
    }
  }, [items, loadPendingWork, toast])

  const refreshQueue = useCallback(async () => {
    if (scope !== current.current) return
    const results = await Promise.allSettled([loadPendingWork(), refreshHistory()])
    if (scope === current.current && results.some(result => result.status === 'rejected' || result.value === false)) {
      toast({ title: 'Status unavailable', description: 'Could not refresh the conversation. Try again shortly.' })
    }
  }, [scope, loadPendingWork, refreshHistory, toast])

  const sendNow = useCallback(async (pendingId: string) => {
    if (!instanceId || !actor || !siteId || sending.current || scope !== current.current ||
      !items.some(item => item.id === pendingId && item.status === 'pending' && item.instance_id === instanceId && item.user_id === actor && item.site_id === siteId)) return
    sending.current = true
    setSendingId(pendingId)
    try {
      const blocker = await readQueueBlocker({ instanceId, siteId, actor })
      if (scope !== current.current) return
      if (blocker.state === 'busy') {
        toast({ title: 'Command still queued', description: 'This work cannot be interrupted. Your command will wait for the conversation to be free.' })
        return
      }
      if (blocker.state === 'confirm' && !window.confirm(
        `Stop your current command and send the queued message now?\n\n${blocker.message.slice(0, 200)}\n\nCancel to keep waiting.`)) return
      const result = await sendPendingWorkNow({ pendingId, instanceId,
        userLogId: blocker.state === 'confirm' ? blocker.id : undefined,
        canSend: user => user === actor && scope === current.current })
      if (scope !== current.current) return
      if (result.success) setItems(rows => rows.filter(item => item.id !== pendingId))
      else toast({ title: 'Could not send now', description: result.error, variant: 'destructive' })
    } catch {
      if (current.current === scope) toast({ title: 'Send not confirmed',
        description: 'Check the queue and conversation before trying again.', variant: 'destructive' })
    } finally {
      if (current.current === scope) {
        sending.current = false
        setSendingId(null)
        void refreshQueue()
      }
    }
  }, [instanceId, actor, siteId, items, scope, refreshQueue, toast])

  return {
    pendingWork: items,
    removePending,
    editPending,
    sendNow,
    sendingId,
    refreshQueue,
    reloadPendingWork: loadPendingWork,
  }
}
