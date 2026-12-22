/** @jest-environment node */
import { updateRequirement, updateRequirementStatus } from "@/app/requirements/actions"
import { moveRequirementGroup } from "@/app/requirements/move-requirement-group"
import { requireRowEdit } from "@/lib/permissions/require-row-edit"

jest.mock("next/cache", () => ({
  revalidatePath: jest.fn(),
}))
jest.mock("next/headers", () => ({
  cookies: jest.fn(),
}))
jest.mock("@/lib/supabase/server", () => ({
  createClient: jest.fn(),
}))
jest.mock('@/lib/permissions/require-row-edit', () => ({ requireRowEdit: jest.fn() }))

const id = '00000000-0000-4000-8000-000000000001'
const siteId = '00000000-0000-4000-8000-000000000002'
const updatedAt = '2026-12-22T00:02:50.610336+00:00'
const expected = { siteId, status: 'on-review', completionStatus: 'pending', updatedAt } as const
const saved = '2026-12-22T00:12:01.123456+00:00'

beforeEach(() => jest.clearAllMocks())

it.each(['backlog', 'in-progress'] as const)('detail and board share a versioned reopen to %s', async target => {
  const rpc = jest.fn(async () => ({ data: { id, status: target, updated_at: saved, completion_status: 'pending' } }))
  const from = jest.fn()
  jest.mocked(requireRowEdit).mockResolvedValue({ rpc, from })
  expect(await updateRequirementStatus(id, target, expected)).toEqual({ data: {
    status: target, completionStatus: 'pending', updatedAt: saved, reopened: true,
  } })
  await moveRequirementGroup(siteId, id, 'status', 'on-review', target, updatedAt)
  expect(requireRowEdit).toHaveBeenCalledWith(siteId, id)
  expect(rpc).toHaveBeenCalledTimes(2)
  for (const call of rpc.mock.calls) expect(call).toEqual(['reopen_requirement_from_web', {
    p_id: id, p_site_id: siteId, p_source: 'on-review', p_target: target, p_completion: 'pending', p_updated_at: updatedAt, p_build: false,
  }])
  expect(from).not.toHaveBeenCalled()
})

it('never falls back to a direct status write or retries on conflict, denial or an unknown result', async () => {
  const rpc = jest.fn().mockResolvedValueOnce({ error: { code: 'PT409' } }).mockResolvedValueOnce({ error: { code: 'PT423' } })
    .mockResolvedValueOnce({ error: { code: '42501' } }).mockResolvedValueOnce({ data: { id } }).mockRejectedValueOnce(new Error('lost response'))
  const from = jest.fn()
  jest.mocked(requireRowEdit).mockResolvedValue({ rpc, from })
  for (let n = 0; n < 5; n++) expect((await updateRequirementStatus(id, 'in-progress', expected, true)).error).toBeTruthy()
  expect(rpc).toHaveBeenCalledTimes(5)
  expect(from).not.toHaveBeenCalled()
  expect((await updateRequirementStatus(id, 'backlog', { ...expected, updatedAt: '' })).error).toBeTruthy()
  expect((await updateRequirementStatus(id, 'backlog', { ...expected, status: 'canceled' })).error).toBeTruthy()
  expect(requireRowEdit).toHaveBeenCalledTimes(5)
})

describe("updateRequirement", () => {
  it("does not rewrite unchanged segment and campaign relations", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: { id, updated_at: saved }, error: null })
    const segmentDelete = jest.fn()
    const segmentInsert = jest.fn()
    const campaignDelete = jest.fn()
    const campaignInsert = jest.fn()

    jest.mocked(requireRowEdit).mockResolvedValue({
      rpc,
      from: jest.fn((table: string) => {
        if (table === "requirement_segments") {
          return {
            select: jest.fn(() => ({
              eq: jest.fn().mockResolvedValue({
                data: [{ segment_id: "segment-1" }],
                error: null,
              }),
            })),
            delete: segmentDelete,
            insert: segmentInsert,
          }
        }
        if (table === "campaign_requirements") {
          return {
            select: jest.fn(() => ({
              eq: jest.fn().mockResolvedValue({ data: [], error: null }),
            })),
            delete: campaignDelete,
            insert: campaignInsert,
          }
        }
        throw new Error(`Unexpected table: ${table}`)
      }),
    })

    const result = await updateRequirement({
      id, siteId, updatedAt,
      title: "Edited",
      description: "Description",
      type: "task",
      priority: "medium",
      workflow: { workflow_nodes: [], workflow_connections: [] },
      outsourceInstructions: 'Edited instructions',
      source: "",
      budget: null,
      segments: ["segment-1"],
      campaigns: [],
      campaign_id: "",
    })

    expect(result).toEqual({
      data: { id, updated_at: saved },
    })
    expect(rpc.mock.calls[0][1].p_fields).not.toHaveProperty('metadata')
    expect(rpc.mock.calls[0][1].p_fields).not.toHaveProperty('status')
    expect(segmentDelete).not.toHaveBeenCalled()
    expect(segmentInsert).not.toHaveBeenCalled()
    expect(campaignDelete).not.toHaveBeenCalled()
    expect(campaignInsert).not.toHaveBeenCalled()
  })
})
