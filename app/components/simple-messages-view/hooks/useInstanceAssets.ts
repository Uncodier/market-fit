import { useState, useCallback, useEffect, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useToast } from '@/app/components/ui/use-toast'
import { InstanceAsset } from '../types'
import { useAttachmentUpload } from './useAttachmentUpload'

interface UseInstanceAssetsProps {
  instanceId?: string
  siteId?: string
  viewerId?: string
  onUploadStart: () => void
}

export const useInstanceAssets = ({ instanceId, siteId, viewerId, onUploadStart }: UseInstanceAssetsProps) => {
  const [assets, setAssets] = useState<InstanceAsset[]>([])
  const { toast } = useToast()
  const scope = useRef({ inserts: 0 })
  const addAsset = useCallback((asset: InstanceAsset) => {
    scope.current.inserts++
    setAssets(current => current.some(item => item.id === asset.id) ? current : [asset, ...current])
  }, [])
  const { uploads, uploadFiles } = useAttachmentUpload({ siteId, instanceId, viewerId, onUploadStart, onSaved: addAsset })

  // Fetch assets for the instance
  const fetchAssets = useCallback(async () => {
    if (!instanceId) return
    const requestScope = scope.current
    const initialInserts = requestScope.inserts
    try {
      const supabase = createClient()
      const { data, error } = await supabase
        .from('assets')
        .select('id, name, file_path, file_type, file_size, site_id, instance_id, created_at')
        .eq('instance_id', instanceId)
        .order('created_at', { ascending: false })

      if (requestScope !== scope.current) return
      if (error) {
        console.error('Error fetching assets:', error)
        toast({
          title: 'Error',
          description: 'Failed to load assets',
          variant: 'destructive'
        })
        return
      }

      // A receipt or realtime insert may have arrived during the initial read.
      if (initialInserts === requestScope.inserts) setAssets(data || [])
      else {
        const rows: InstanceAsset[] = data || []
        const ids = new Set(rows.map(row => row.id))
        setAssets(current => [...current.filter(row => !ids.has(row.id)), ...rows])
      }
    } catch (error) {
      if (requestScope !== scope.current) return
      console.error('Error fetching assets:', error)
      toast({
        title: 'Error',
        description: 'Failed to load assets',
        variant: 'destructive'
      })
    }
  }, [instanceId, toast])

  // Delete asset
  const deleteAsset = async (assetId: string) => {
    try {
      const supabase = createClient()
      
      // Get asset info before deletion
      const asset = assets.find(a => a.id === assetId)
      if (!asset) return

      // Delete from storage first
      // Extract the storage path from the full URL
      const urlParts = asset.file_path.split('/')
      const storagePath = urlParts[urlParts.length - 2] + '/' + urlParts[urlParts.length - 1]
      const { error: storageError } = await supabase
        .storage
        .from('assets')
        .remove([storagePath])

      if (storageError) {
        console.error('Error deleting file from storage:', storageError)
        // Continue with database deletion even if storage deletion fails
      }

      // Delete from database
      const { error: dbError } = await supabase
        .from('assets')
        .delete()
        .eq('id', assetId)

      if (dbError) {
        console.error('Error deleting asset from database:', dbError)
        toast({
          title: 'Error',
          description: 'Failed to delete asset',
          variant: 'destructive'
        })
        return
      }

      // Remove from local state
      setAssets(prev => prev.filter(a => a.id !== assetId))
      
      toast({
        title: 'Success',
        description: 'Asset deleted successfully'
      })
    } catch (error) {
      console.error('Error deleting asset:', error)
      toast({
        title: 'Error',
        description: 'Failed to delete asset',
        variant: 'destructive'
      })
    }
  }

  // Set up real-time subscription
  useEffect(() => {
    const subscriptionScope = scope.current
    if (!instanceId) return

    const supabase = createClient()
    
    // Initial fetch
    fetchAssets()

    // Set up real-time subscription
    const channel = supabase
      .channel(`instance-assets-${instanceId}-${Date.now()}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'assets',
          filter: `instance_id=eq.${instanceId}`
        },
        (payload: { eventType: string; old: { id?: string }; new: unknown }) => {
          if (subscriptionScope !== scope.current) return
          if (payload.eventType === 'INSERT') {
            addAsset(payload.new as InstanceAsset)
            return
          }
          setAssets((current) => {
            if (payload.eventType === 'DELETE') {
              return current.filter((asset) => asset.id !== payload.old.id)
            }
            const next = payload.new as InstanceAsset
            return current.map((asset) => asset.id === next.id ? next : asset)
          })
        }
      )
      .subscribe((status: string) => {
        console.log(`[useInstanceAssets] Subscription status for ${instanceId}:`, status)
      })

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        console.log(`[useInstanceAssets] Visibility changed to visible, refreshing assets for ${instanceId}`)
        fetchAssets()
      }
    }

    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      scope.current = { inserts: 0 }
      setAssets([])
      console.log(`[useInstanceAssets] Cleaning up subscription for ${instanceId}`)
      document.removeEventListener('visibilitychange', handleVisibility)
      supabase.removeChannel(channel)
    }
  }, [instanceId, siteId, viewerId, addAsset, fetchAssets])

  const savingUrl = uploads[0]?.url
  return {
    assets: assets.filter(asset => asset.instance_id === instanceId && asset.file_path !== savingUrl),
    uploads,
    uploadFiles,
    deleteAsset,
    refetchAssets: fetchAssets
  }
}




