import { isKnownDemoSite } from "@/lib/demo-data/registry"
import type { Lead, Segment } from "./types"

type DemoClientFixture = {
  site_id: string
  id: string
  name: string
  email?: string
  phone?: string
  company?: string | { name?: string }
  company_id?: string
  position?: string
  status: Lead["status"]
  segment_id?: string
  created_at: string
  updated_at?: string
}

type DemoClientData = {
  leads?: DemoClientFixture[]
  segments?: (Segment & { site_id: string })[]
  companies?: { id: string; site_id: string; name: string }[]
}

export async function getDemoClients(siteId: string) {
  if (!isKnownDemoSite(siteId)) return { clients: [], segments: [] }
  const { getDemoData } = await import("@/lib/demo-data")
  const data: DemoClientData | null = await getDemoData(siteId)
  if (!data) throw new Error("Unable to load demo clients")
  const companies = new Map((data.companies ?? []).filter((row) => row.site_id === siteId).map((row) => [row.id, row.name]))
  return {
    clients: (data.leads ?? []).filter((row) => row.site_id === siteId).map(({ company, ...row }) => ({
      ...row,
      company: (row.company_id && companies.get(row.company_id)) || (typeof company === "string" ? company : company?.name) || "",
    })),
    segments: (data.segments ?? []).filter((row) => row.site_id === siteId).map(({ id, name }) => ({ id, name })),
  }
}

export function filterDemoClients(clients: Awaited<ReturnType<typeof getDemoClients>>["clients"], options: {
  query: string; status: string; segmentId?: string; sort: string
}) {
  const normalize = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase()
  const query = normalize(options.query.trim())
  const date = (row: DemoClientFixture) => options.sort === "updated_at" ? row.updated_at || row.created_at : row.created_at
  return clients.filter((row) =>
    (options.status === "all" || row.status === options.status) &&
    (options.segmentId === undefined || row.segment_id === options.segmentId) &&
    (!query || [row.name, row.email, row.phone, row.company, row.position].some((value) => value && normalize(value).includes(query)))
  ).sort((a, b) => date(a).localeCompare(date(b)) * (options.sort === "oldest" ? 1 : -1))
}