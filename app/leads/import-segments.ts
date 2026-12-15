import { isLeadSegmentId } from "./segment-scope"

type SegmentOption = { id: string; name: string }

const nameKey = (name: string) => name.replace(/\s+/g, "").toLowerCase()

export function hasImportSegment(value: unknown): boolean {
  return value != null && (typeof value !== "string" || value.trim() !== "")
}

export function createImportSegmentResolver(segments: SegmentOption[]) {
  const ids = new Map<string, string>()
  const names = new Map<string, string | null>()
  for (const { id, name } of segments) {
    ids.set(id.toLowerCase(), id)
    const key = nameKey(name)
    names.set(key, names.has(key) ? null : id)
  }

  return (value: unknown): { id: string | null; error?: string } => {
    if (!hasImportSegment(value)) return { id: null }
    if (typeof value !== "string") return { id: null, error: "Segment must be a name or ID." }

    const trimmed = value.trim()
    const key = nameKey(trimmed)
    const id = isLeadSegmentId(trimmed) ? ids.get(trimmed.toLowerCase()) : names.get(key)
    if (id === null) return { id: null, error: "Multiple segments match this name. Use the segment ID instead." }
    if (id) return { id }
    // Older Leads exports used this label for rows without a segment.
    if (key === "nosegment") return { id: null }
    return { id: null, error: "Segment not found in this site. Use an existing name or ID." }
  }
}