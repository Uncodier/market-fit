import { availableDemos } from "@/lib/demo-data/registry"
import { filterDemoClients, getDemoClients } from "@/app/leads/demo-clients"

it.each(availableDemos)("loads only that workspace's clients and segments in $name", async ({ id }) => {
  const { clients, segments } = await getDemoClients(id)
  expect(clients.length).toBeGreaterThan(0)
  expect(clients.every((client) => client.site_id === id)).toBe(true)
  expect(segments.length).toBeGreaterThan(0)
  const segment = segments.find(({ id }) => clients.some(({ segment_id }) => segment_id === id))!
  const matches = filterDemoClients(clients, { query: "", status: "all", sort: "newest", segmentId: segment.id })
  expect(matches.length).toBeGreaterThan(0)
  expect(matches.every(({ segment_id }) => segment_id === segment.id)).toBe(true)
})

it("combines status and search without interpreting an unknown segment as all clients", async () => {
  const { clients } = await getDemoClients("demo-ecom-es-456")
  const filter = { query: "maria garcia", status: "converted", sort: "newest" }
  expect(filterDemoClients(clients, filter).map(({ id }) => id)).toEqual(["lead-ecom-1"])
  expect(filterDemoClients(clients, { ...filter, status: "lost" })).toEqual([])
  expect(filterDemoClients(clients, { ...filter, segmentId: "seg-unknown" })).toEqual([])
  await expect(getDemoClients("demo-unknown")).resolves.toEqual({ clients: [], segments: [] })
  await expect(getDemoClients("10000000-0000-4000-8000-000000000001")).resolves.toEqual({ clients: [], segments: [] })
})