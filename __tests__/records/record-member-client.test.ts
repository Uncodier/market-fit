import { listRecordAccessMembers, readSharedPreviews, setRecordMemberAccess } from "@/app/records/lib/record-member-access"

const mockRpc = jest.fn()
const client = { rpc: mockRpc, _isDemo: false }
jest.mock("@/lib/supabase/client", () => ({ createClient: () => client }))
const record = "67cc4e32-123a-45f0-afa7-5856accbed35"
const member = "57cc4e32-123a-45f0-afa7-5856accbed35"
beforeEach(() => { mockRpc.mockReset(); client._isDemo = false })

function pageResult(data: unknown[], count: number) {
  const range = jest.fn().mockResolvedValue({ data, count })
  mockRpc.mockReturnValueOnce({ order: () => ({ range }) })
  return range
}

it("loads minimal member identities and preserves overlapping access sources", async () => {
  const row = { member_id: member, binding: record, acl_revision: 12, can_grant: true, display_name: "Avery", explicit_access: true, inherited_access: true }
  pageResult([{ ...row, extra: "not projected" }], 1)
  expect(await listRecordAccessMembers(record)).toEqual([row])
  expect(mockRpc).toHaveBeenCalledWith("list_record_access_members", { p_record_id: record }, { count: "exact" })
})

it("rejects incomplete rosters rather than presenting an empty access list", async () => {
  pageResult([{ member_id: member }], 1)
  await expect(listRecordAccessMembers(record)).rejects.toThrow(/could not load/i)
})

it("continues after a server row cap and fails on duplicate or incomplete pages", async () => {
  const a = { member_id: member, binding: record, acl_revision: 12, can_grant: true, display_name: "Zoe", explicit_access: false, inherited_access: true }
  const b = { ...a, member_id: record, display_name: "Ana" }
  pageResult([a], 2)
  const range = pageResult([b], 2)
  expect(await listRecordAccessMembers(record)).toEqual([b, a])
  expect(range).toHaveBeenCalledWith(1, 1000)
  for (const partial of [[a], []]) {
    pageResult([a], 2); pageResult(partial, 2)
    await expect(listRecordAccessMembers(record)).rejects.toThrow(/could not load/i)
  }
})

it("sends only the requested change, never retries a refused mutation", async () => {
  const retry = jest.fn().mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: { message: "internal" } })
  mockRpc.mockReturnValue({ retry })
  await setRecordMemberAccess(record, member, record, 12, true)
  expect(mockRpc).toHaveBeenCalledWith("set_record_member_access", { p_record_id: record, p_member_id: member, p_binding: record, p_expected_revision: 12, p_granted: true })
  await expect(setRecordMemberAccess(record, member, record, 12, false)).rejects.toThrow(/could not confirm/i)
  expect(mockRpc).toHaveBeenCalledTimes(2)
  expect(retry.mock.calls).toEqual([[false], [false]])
})

it("does not send demo, malformed or ambiguous changes", async () => {
  await expect(listRecordAccessMembers("invalid")).rejects.toThrow()
  await expect(setRecordMemberAccess(record, "unknown", record, 12, true)).rejects.toThrow()
  await expect(setRecordMemberAccess(record, member, record, 12, "false" as unknown as boolean)).rejects.toThrow()
  await expect(setRecordMemberAccess(record, member, "", 12, true)).rejects.toThrow()
  for (const rev of [-1, NaN, 1.25, 2147483648]) await expect(setRecordMemberAccess(record, member, record, rev, true)).rejects.toThrow()
  client._isDemo = true
  await expect(listRecordAccessMembers(record)).rejects.toThrow()
  await expect(setRecordMemberAccess(record, member, record, 12, true)).rejects.toThrow()
  expect(mockRpc).not.toHaveBeenCalled()
})

it("accepts only minimal ordered preview pages, never unknown fields, repeated IDs or a raw-table fallback", async () => {
  const row = { record_id: record, title: "Title", body: "Text" }
  const signal = new AbortController().signal
  const reply = (rows: unknown[]) => mockRpc.mockReturnValueOnce({ order: () => ({
    abortSignal: () => Promise.resolve({ data: rows, error: null }),
  }) })
  reply([row]); expect(await readSharedPreviews(member, null, signal)).toEqual([row])
  expect(mockRpc).toHaveBeenCalledWith("read_my_shared_records", { p_site_id: member, p_after: null })
  for (const rows of [[{ ...row, data: { file: "private" } }], [row, row], [{ ...row, body: 5 }]]) {
    reply(rows); await expect(readSharedPreviews(member, null, signal)).rejects.toThrow(/unavailable/i)
  }
  reply([row]); await expect(readSharedPreviews(member, record, signal)).rejects.toThrow(/unavailable/i)
})