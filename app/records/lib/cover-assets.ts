import { createAsset, uploadAssetFile } from "@/app/assets/actions"
import { createClient } from "@/lib/supabase/client"

export const coverTypes = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"]
export type CoverImage = { id: string; name: string; file_path: string }

export function isCoverPath(path: string) {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!base) return false
  try {
    const url = new URL(path)
    return url.origin === new URL(base).origin && !url.username && !url.password && !url.search && !url.hash &&
      /^\/storage\/v1\/object\/public\/assets\/[\w./-]+\.(png|jpe?g|webp|gif|avif)$/i.test(url.pathname)
  } catch { return false }
}

export async function loadCoverImages(site: string, id?: string): Promise<CoverImage[]> {
  const query = createClient().from("assets").select("id,name,file_path").eq("site_id", site)
    .is("canvas_import_source_id", null).in("file_type", coverTypes)
  const { data, error } = await (id ? query.eq("id", id) : query.order("created_at", { ascending: false }))
  if (error) throw error
  return (data ?? []).filter((row: CoverImage) => isCoverPath(row.file_path))
}

export async function uploadCover(site: string, file: File): Promise<CoverImage> {
  if (!coverTypes.includes(file.type) || !file.size || file.size > 8 * 1024 ** 2) throw new Error("Invalid cover")
  const extension = file.type.slice(6)
  const { path } = await uploadAssetFile(new File([file], `cover.${extension}`, { type: file.type }))
  if (!path || !isCoverPath(path)) throw new Error("Upload failed")
  const { asset } = await createAsset({ name: file.name, file_path: path, file_type: file.type, file_size: file.size, site_id: site })
  if (!asset) throw new Error("Asset creation failed")
  return asset
}