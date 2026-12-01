import type { SupabaseClient } from "@supabase/supabase-js"

const PAGE_SIZE = 250
const MAX_PAGES = 100

export async function readImportSegments(supabase: SupabaseClient, siteId: string) {
  const segments: { id: string; name: string }[] = []
  const seen = new Set<string>()
  let total: number | null = null

  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error, count } = await supabase.from("segments")
      .select("id,name", { count: "exact" }).eq("site_id", siteId).order("id")
      .range(segments.length, segments.length + PAGE_SIZE - 1)

    if (error || !data || count == null || (total !== null && total !== count)) break
    total = count
    for (const segment of data) {
      if (seen.has(segment.id)) return null
      seen.add(segment.id)
      segments.push(segment)
    }
    if (segments.length === total) return segments
    if (data.length === 0 || segments.length > total) break
  }
  // A partial directory could incorrectly resolve an ambiguous name.
  return null
}