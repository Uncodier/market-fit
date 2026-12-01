/** @jest-environment node */

import { createImportSegmentResolver } from "@/app/leads/import-segments"
import { importLeads } from "@/app/leads/transfer-actions"
import { createClient } from "@/lib/supabase/server"

jest.mock("@/lib/supabase/server", () => ({ createClient: jest.fn() }))

const siteId = "11111111-1111-4111-8111-111111111111"
const segmentId = "aaaaaaaa-1111-4111-8111-111111111111"
const duplicateId = "bbbbbbbb-1111-4111-8111-111111111111"
const otherSiteSegmentId = "cccccccc-1111-4111-8111-111111111111"
const segment = { id: segmentId, name: "Partner Accounts" }
const duplicate = { id: duplicateId, name: "PartnerAccounts" }

const getUser = jest.fn()
const rpc = jest.fn()
const range = jest.fn()
const order = jest.fn(() => ({ range }))
const eq = jest.fn(() => ({ order }))
const selectSegments = jest.fn(() => ({ eq }))
const insert = jest.fn((data: unknown) => ({ select: async () => ({ data, error: null }) }))
const from = jest.fn((table: string) => {
  if (table === "segments") return { select: selectSegments }
  if (table === "leads") return { insert }
  throw new Error(`Unexpected table: ${table}`)
})

const lead = (segment_id?: string, index = 0) => ({ email: `lead${index}@example.com`, segment_id })

beforeEach(() => {
  jest.clearAllMocks()
  getUser.mockResolvedValue({ data: { user: { id: "signed-in-user" } }, error: null })
  rpc.mockResolvedValue({ data: true, error: null })
  range.mockReset().mockResolvedValue({ data: [segment], count: 1, error: null })
  jest.mocked(createClient).mockResolvedValue({ from, rpc, auth: { getUser } } as never)
})

it("ignores case and whitespace in names without creating segments", async () => {
  const result = await importLeads([
    lead("  pARTNER\t accounts  "), lead("PartnerAccounts", 1), lead(` ${segmentId.toUpperCase()} `, 2),
    lead("  ", 3), lead("No Segment", 4),
  ], siteId)
  expect(result).toMatchObject({ success: true, count: 5 })
  expect(createClient).toHaveBeenCalledWith(true)
  expect(rpc).toHaveBeenCalledWith("user_can", { p_site_id: siteId, p_command: "insert" })
  expect(eq).toHaveBeenCalledWith("site_id", siteId)
  expect(insert.mock.calls[0][0]).toEqual([segmentId, segmentId, segmentId, null, null]
    .map(segment_id => expect.objectContaining({ segment_id, site_id: siteId, user_id: "signed-in-user" })))
  expect(from.mock.calls).toEqual([["segments"], ["leads"]])
})

it("rejects ambiguous names even on another page and accepts their IDs", async () => {
  range.mockResolvedValueOnce({ data: [segment], count: 2, error: null })
    .mockResolvedValueOnce({ data: [duplicate], count: 2, error: null })

  expect(await importLeads([lead("Partner Accounts")], siteId)).toEqual({
    success: false, count: 0, errors: ["Row 1: Multiple segments match this name. Use the segment ID instead."],
  })
  expect(range.mock.calls).toEqual([[0, 249], [1, 250]])
  expect(insert).not.toHaveBeenCalled()

  range.mockResolvedValue({ data: [segment, duplicate], count: 2, error: null })
  expect(await importLeads([lead(duplicateId)], siteId)).toMatchObject({ success: true, count: 1 })
  expect(insert.mock.calls[0][0]).toEqual([expect.objectContaining({ segment_id: duplicateId })])
})

it("rejects unknown names and foreign IDs without writing any part of the file", async () => {
  const result = await importLeads([lead(segmentId), lead(otherSiteSegmentId, 1), lead("Unknown", 2)], siteId)
  expect(result).toMatchObject({ success: false, count: 0, errors: [
    expect.stringMatching(/^Row 2: Segment not found/), expect.stringMatching(/^Row 3: Segment not found/),
  ] })
  expect(insert).not.toHaveBeenCalled()
})

it("does not look up segments for imports without a segment value", async () => {
  expect(await importLeads([lead(), lead("\t", 1)], siteId)).toMatchObject({ success: true, count: 2 })
  expect(from.mock.calls).toEqual([["leads"]])
})

it("fails closed when the segment directory cannot be verified", async () => {
  range.mockResolvedValueOnce({ data: [segment], count: 2, error: null })
    .mockResolvedValueOnce({ data: [], count: 2, error: null })
  expect(await importLeads([lead(segmentId)], siteId)).toMatchObject({
    success: false, count: 0, errors: [expect.stringContaining("Could not verify")],
  })
  expect(insert).not.toHaveBeenCalled()
})

it("denies signed-out users before querying site permissions and read-only users before lookup", async () => {
  getUser.mockResolvedValueOnce({ data: { user: null }, error: null })
  expect(await importLeads([lead(segmentId)], siteId)).toMatchObject({ success: false, count: 0 })
  expect(rpc).not.toHaveBeenCalled()
  rpc.mockResolvedValueOnce({ data: false, error: null })
  expect(await importLeads([lead(segmentId)], siteId)).toMatchObject({ success: false, count: 0 })
  expect(from).not.toHaveBeenCalled()
})

it("rejects non-string segment values and does not reserve the legacy label over a real segment", () => {
  const resolve = createImportSegmentResolver([{ ...segment, name: "No Segment" }])
  expect(resolve({ id: segmentId })).toEqual({ id: null, error: "Segment must be a name or ID." })
  expect(resolve(" no segment ")).toEqual({ id: segmentId })
})