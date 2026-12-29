import { useLayoutEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { trackedUploadBody } from '@/lib/supabase/upload-progress'
import { useToast } from '@/app/components/ui/use-toast'
import { createAsset } from '@/app/assets/actions'
import type { InstanceAsset } from '../types'

export interface AttachmentUpload {
  id: string
  file: File
  queued: boolean
  percent: number | null
  url?: string
}

interface UploadOptions {
  siteId?: string
  instanceId?: string
  viewerId?: string
  onUploadStart: () => void
  onSaved: (asset: InstanceAsset) => void
}

function fileTypeFolder(mimeType: string) {
  if (mimeType.startsWith('image/')) return 'image'
  if (mimeType.startsWith('video/')) return 'video'
  if (mimeType.startsWith('audio/')) return 'audio'
  if (mimeType.startsWith('text/') || mimeType === 'application/csv') return 'text'
  if (mimeType === 'application/pdf') return 'pdf'
  if (/word|document/.test(mimeType)) return 'document'
  if (/excel|spreadsheet/.test(mimeType)) return 'spreadsheet'
  if (/json|xml/.test(mimeType)) return 'data'
  if (/zip|tar|rar|gzip/.test(mimeType)) return 'archive'
  return 'other'
}

function storageName(file: File) {
  const base = file.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9.-]+/g, '_').replace(/^_+|_+$/g, '')
  const extension = file.name.match(/\.[a-z0-9]+$/i)?.[0] ?? ''
  return `${base || 'file'}_${Date.now()}${extension}`
}

export function useAttachmentUpload({ siteId, instanceId, viewerId, onUploadStart, onSaved }: UploadOptions) {
  const { toast } = useToast()
  const [uploads, setUploads] = useState<AttachmentUpload[]>([])
  const currentBatch = useRef<symbol | null>(null)
  useLayoutEffect(() => () => {
    if (currentBatch.current) {
      currentBatch.current = null
      setUploads([])
    }
  }, [siteId, instanceId, viewerId])

  async function uploadFiles(files: File[]) {
    if (!siteId || !instanceId || currentBatch.current) return
    const valid = files.filter(file => file.size <= 5 * 1024 * 1024)
    if (valid.length !== files.length) {
      toast({ title: 'File too large', description: 'Files larger than 5 MB were skipped.', variant: 'destructive' })
    }
    if (!valid.length) return

    const batch = Symbol()
    currentBatch.current = batch
    const pending = valid.map((file, index) => ({ id: `${Date.now()}-${index}`, file, queued: true, percent: null }))
    setUploads(pending)
    onUploadStart()

    // Keep the existing sequential transfers, but show the entire selection immediately.
    for (const { file, id } of pending) {
      if (currentBatch.current !== batch) return
      const update = (change: Partial<AttachmentUpload>) => {
        if (currentBatch.current === batch) {
          setUploads(items => items.map(item => item.id === id ? { ...item, ...change } : item))
        }
      }
      let saving = false
      try {
        update({ queued: false })
        const bucket = createClient().storage.from('assets')
        const path = `${siteId}/${fileTypeFolder(file.type)}/${storageName(file)}`
        const body = trackedUploadBody(file, percent => update({ percent }))
        const { data, error } = await bucket.upload(path, body, { cacheControl: '3600', upsert: false })
        if (error || !data) throw new Error('Upload failed')
        const { data: { publicUrl } } = bucket.getPublicUrl(data.path)
        saving = true
        update({ percent: 100, url: publicUrl })
        const { asset, error: assetError } = await createAsset({
          name: file.name, file_path: publicUrl, file_type: file.type || 'application/octet-stream',
          file_size: file.size, site_id: siteId, instance_id: instanceId, tags: ['attachment'],
        })
        if (assetError || !asset) throw new Error('Asset creation failed')
        if (currentBatch.current === batch) {
          onSaved({ ...asset, instance_id: instanceId, file_size: asset.file_size ?? file.size })
        }
      } catch {
        if (currentBatch.current === batch) toast({
          title: saving ? 'Could not save attachment' : 'Upload failed',
          description: saving ? `${file.name} was uploaded but could not be attached.` : `Could not upload ${file.name}. Please try again.`,
          variant: 'destructive',
        })
      } finally {
        if (currentBatch.current === batch) setUploads(items => items.filter(item => item.id !== id))
      }
    }
    if (currentBatch.current === batch) currentBatch.current = null
  }

  return { uploads, uploadFiles }
}