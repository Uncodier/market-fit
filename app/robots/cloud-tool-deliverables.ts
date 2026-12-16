import { cloudRevisionFormat } from '@/lib/cloud-file-url'

export interface CloudFileActivity {
  instance_id?: string
  site_id?: string
  tool_name?: string
  tool_result?: unknown
  file_receipt?: CompactFileReceipt
  created_at: string
}

export interface CompactFileReceipt {
  instance_id: string
  file_id: string
  version: number
  name?: string
  archive_url: string
}

export interface CloudDeliverable {
  fileId: string
  name?: string
  version: number
  url: string
  createdAt: string
}

/** Keep private revision URLs on the authenticated ZIP path, never the public proxy. */
export function cloudViewerUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !cloudRevisionFormat(value)) return null
  const [path, query] = value.split('?')
  const params = new URLSearchParams(query)
  return `${path}?version=${params.get('version')}&format=zip`
}

/** A private document is not evidence of an application repository or database. */
export function isCloudOnlyContent(previewUrl: unknown, sourceUrl: unknown): boolean {
  const urls = [previewUrl, sourceUrl].filter((value): value is string => typeof value === 'string' && !!value)
  return urls.length > 0 && urls.every(value => cloudRevisionFormat(value) !== null)
}

/** Inspect only known result envelopes, not document content, arguments or prose. */
export function cloudToolDeliverables(logs: readonly CloudFileActivity[], instanceId: string, siteId: string): CloudDeliverable[] {
  const revisions: CloudDeliverable[] = []
  for (const log of logs) {
    if (log.instance_id !== instanceId || log.site_id !== siteId ||
      !['write_cloud_file', 'deliver_file', 'tools'].includes(log.tool_name ?? '')) continue
    let result: unknown = log.file_receipt ?? log.tool_result
    let identified = log.file_receipt != null || log.tool_name !== 'tools'
    for (let depth = 0; depth < 8; depth++) {
      if (!result || typeof result !== 'object' || Array.isArray(result)) break
      const receipt = result as Record<string, unknown>
      if (receipt.ok === false || receipt.success === false || receipt.error || receipt.state === 'conflict') break
      // Generic tool dispatch must identify a file tool, not just contain a receipt-shaped object.
      if (!identified && typeof receipt.name === 'string') {
        if (!['write_cloud_file', 'deliver_file'].includes(receipt.name)) break
        identified = true
      }
      if (typeof receipt.file_id === 'string' && Number.isInteger(receipt.version)) {
        if (!identified || receipt.saved === false) break
        const url = cloudViewerUrl(receipt.archive_url) ?? cloudViewerUrl(receipt.download_url)
        if (!url || receipt.instance_id !== instanceId) break
        const [path, query] = url.split('?')
        if (path !== `/api/robots/instance/${instanceId}/cloud-files/${receipt.file_id}` ||
          Number(new URLSearchParams(query).get('version')) !== receipt.version) break
        const next = { fileId: receipt.file_id, version: receipt.version as number, url, createdAt: log.created_at }
        revisions.push(typeof receipt.name === 'string' && receipt.name.trim() ? { ...next, name: receipt.name.trim() } : next)
        break
      }
      result = receipt.output ?? receipt.result ?? receipt.data
    }
  }
  return mergeCloudDeliverables(revisions)
}

export function mergeCloudDeliverables(...groups: readonly CloudDeliverable[][]): CloudDeliverable[] {
  const files = new Map<string, CloudDeliverable>()
  for (const next of groups.flat()) {
    const key = `${next.fileId}:${next.version}`
    const previous = files.get(key)
    if (!previous || next.createdAt > previous.createdAt) files.set(key, next)
  }
  return [...files.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.version - a.version)
}
/** Workspace tabs represent files; their history stays inside the viewer. */
export function latestCloudFiles(revisions: CloudDeliverable[]): CloudDeliverable[] {
  const latest = new Map<string, CloudDeliverable>()
  for (const revision of revisions) {
    const previous = latest.get(revision.fileId)
    if (!previous || revision.version > previous.version) latest.set(revision.fileId, revision)
  }
  return [...latest.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.version - a.version)
}
