import { createClient } from '@/lib/supabase/client'
import { hintRobotRead } from '@/lib/supabase/robot-read'
import { cloudToolDeliverables, mergeCloudDeliverables, type CloudDeliverable } from './cloud-tool-deliverables'

export const CLOUD_FILE_PAGE_SIZE = 500

/** Read only file receipts under the user's RLS scope, never the full chat history. */
export async function fetchCloudToolDeliverables(instanceId: string, siteId: string, latestOnly = false): Promise<CloudDeliverable[]> {
  const supabase = createClient()
  let files: CloudDeliverable[] = []
  for (let offset = 0; ; offset += CLOUD_FILE_PAGE_SIZE) {
    const query = supabase
      .from('instance_log_file_receipts')
      .select('instance_id, site_id, created_at, file_id, name, version, archive_url, download_url')
      .eq('instance_id', instanceId)
      .eq('site_id', siteId)
      .order('created_at', { ascending: !latestOnly })
      .order('id', { ascending: !latestOnly })
    hintRobotRead(query, instanceId)
    const { data, error } = await query.range(offset, latestOnly ? 0 : offset + CLOUD_FILE_PAGE_SIZE - 1)
    if (error || !Array.isArray(data)) throw new Error('Failed to load instance files')
    const receipts = data.map(row => ({ instance_id: row.instance_id, site_id: row.site_id, created_at: row.created_at,
      tool_name: 'deliver_file', tool_result: row }))
    files = mergeCloudDeliverables(files, cloudToolDeliverables(receipts, instanceId, siteId))
    if (latestOnly || data.length < CLOUD_FILE_PAGE_SIZE) return files
  }
}