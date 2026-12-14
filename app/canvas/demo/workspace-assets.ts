import { isKnownDemoSite } from '@/lib/demo-data/registry'

type AssetRow = {
  id: string; site_id: string; name: string; file_type: string; created_at: string
}

// The shelf needs identities and file types, never paths, thumbnails or file contents.
export type DemoAssetPreview = { id: string; name: string; mime: string }

export async function readDemoAssetPreviews(siteId: string): Promise<DemoAssetPreview[]> {
  if (!isKnownDemoSite(siteId)) return []
  const { getDemoData } = await import('@/lib/demo-data')
  const data = await getDemoData(siteId)
  if (!Array.isArray(data?.assets)) throw new Error('Demo asset library unavailable.')

  // Match /assets: the finalized workspace rows, filtered by site, newest first.
  return (data.assets as AssetRow[])
    .filter(row => row.site_id === siteId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map(({ id, name, file_type }) => ({ id, name, mime: file_type }))
}