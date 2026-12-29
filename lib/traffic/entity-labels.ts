import { createClient } from "@/lib/supabase/server"
import { recordedLabel, text, TRAFFIC_UUID } from "./buckets"
import type { TrafficBucket } from "./types"

type Entity = "campaigns" | "segments"
type Reference = { table: Entity; id: string; prefix: string }
type Dimension = { kind: "campaigns" | "pages" } | {
  kind: "referrals"
  campaignByReferral: ReadonlyMap<string, string>
}

function referenceFor(name: string, dimension: Dimension): Reference | null {
  if (dimension.kind === "pages") {
    const [section, id, rest] = name.split(" > ")
    if (rest !== undefined || !id || !TRAFFIC_UUID.test(id)) return null
    if (section !== "Campaigns" && section !== "Segments") return null
    return { table: section === "Campaigns" ? "campaigns" : "segments", id: id.toLowerCase(), prefix: `${section} > ` }
  }
  const id = dimension.kind === "referrals" ? dimension.campaignByReferral.get(name) : name
  if (!id || !TRAFFIC_UUID.test(id)) return null
  return { table: "campaigns", id: id.toLowerCase(), prefix: name.slice(0, -id.length) }
}

/** Decorate only ranked rows. Never regroup sessions by mutable, non-unique titles. */
export async function resolveTrafficLabels(rows: TrafficBucket[], siteId: string, dimension: Dimension) {
  const references = rows.map(row => referenceFor(row.name, dimension))
  const ids = { campaigns: new Set<string>(), segments: new Set<string>() }
  for (const ref of references) if (ref) ids[ref.table].add(ref.id)
  if (!ids.campaigns.size && !ids.segments.size) return rows

  const client = await createClient(true)
  const names = { campaigns: new Map<string, string>(), segments: new Map<string, string>() }
  await Promise.all((["campaigns", "segments"] as const).map(async table => {
    if (!ids[table].size) return
    const field = table === "campaigns" ? "title" : "name"
    const { data, error } = await client.from(table).select(`id,site_id,${field}`)
      .eq("site_id", siteId).in("id", [...ids[table]])
    if (error || !Array.isArray(data)) return
    for (const row of data) {
      const label = text(row[field])
      if (row.site_id === siteId && ids[table].has(row.id) && label && !TRAFFIC_UUID.test(label)) {
        names[table].set(row.id, label)
      }
    }
  }))

  const labels = references.map((ref, index) => {
    if (!ref) return rows[index].name
    const name = names[ref.table].get(ref.id)
    if (!name) return `${ref.prefix}${ref.table === "campaigns" ? "Campaign" : "Segment"} · ${ref.id.slice(0, 8)}`
    return ref.prefix ? ref.prefix + name : recordedLabel(name, ["No campaign", "Other"])
  })
  return rows.map((row, index) => {
    const ref = references[index]
    const name = labels[index]
    if (ref && labels.indexOf(name) !== labels.lastIndexOf(name)) {
      return { ...row, name: `${name} (${ref.id})` }
    }
    return { ...row, name }
  })
}