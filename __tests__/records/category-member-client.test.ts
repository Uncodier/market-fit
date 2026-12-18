import { listCategoryAccessMembers, setCategoryMemberAccess } from "@/app/records/lib/category-member-access"

const rpc = jest.fn()
const client = { rpc, _isDemo: false, _isMock: false }
jest.mock("@/lib/supabase/client", () => ({ createClient: () => client }))
const category = "accde012-0542-4958-939b-be062f6a6729"
const member = "13935706-08ec-4427-aa58-fb30bd61fc1b"
const binding = "c9b61e80-2cd1-4251-bca5-26c068d21ec7"
const first = { member_id: member, binding, acl_revision: 4, display_name: "Zoe", explicit_access: true, inherited_access: true, can_grant: false }
const next = { ...first, member_id: "23935706-08ec-4427-aa58-fb30bd61fc1b", display_name: "Ada", acl_revision: 0 }
beforeEach(() => { rpc.mockReset(); client._isDemo = false; client._isMock = false })

function page(data: unknown, count: unknown, error: unknown = null) {
  const range = jest.fn().mockResolvedValue({ data, count, error })
  const order = jest.fn(() => ({ range }))
  rpc.mockReturnValueOnce({ order })
  return { order, range }
}

it("loads all members beyond a server row cap, projecting only the access contract", async () => {
  const a = page([{ ...first, private_data: "not for the roster" }], 2)
  const b = page([next], 2)
  expect(await listCategoryAccessMembers(category)).toEqual([next, first])
  expect(rpc.mock.calls).toEqual(Array(2).fill(["list_category_access_members", { p_category_id: category }, { count: "exact" }]))
  expect(a.order).toHaveBeenCalledWith("member_id")
  expect(a.range).toHaveBeenCalledWith(0, 999)
  expect(b.range).toHaveBeenCalledWith(1, 1000)
  page([], 0)
  expect(await listCategoryAccessMembers(category)).toEqual([])
})

it("does not pass through a partial, duplicated, out-of-order or changing roster", async () => {
  for (const [rows, count] of [[[], 2], [[first], 2], [[next], 3], [[next, next], 2]]) {
    page([first], 2); page(rows, count)
    await expect(listCategoryAccessMembers(category)).rejects.toThrow(/could not load/i)
  }
  page([next, first], 2)
  await expect(listCategoryAccessMembers(category)).rejects.toThrow()
  page([first], null)
  await expect(listCategoryAccessMembers(category)).rejects.toThrow()
  page([], 0, { code: "42501" })
  await expect(listCategoryAccessMembers(category)).rejects.toThrow()
})

it.each([{ member_id: "bad" }, { binding: undefined }, { acl_revision: -1 }, { acl_revision: 1.5 },
  { acl_revision: 2147483648 }, { explicit_access: null }, { can_grant: "yes" }, { inherited_access: undefined }, { display_name: "   " }])(
  "rejects a malformed member (%j) rather than showing a misleading control", async invalid => {
    page([{ ...first, ...invalid }], 1)
    await expect(listCategoryAccessMembers(category)).rejects.toThrow(/could not load/i)
  })

it("passes a scope signal to the transport and does not start another page for a retired read", async () => {
  const controller = new AbortController()
  const abortSignal = jest.fn(async () => {
    controller.abort()
    return { data: [first], count: 2, error: null }
  })
  rpc.mockReturnValueOnce({ order: () => ({ range: () => ({ abortSignal }) }) })
  await expect(listCategoryAccessMembers(category, controller.signal)).rejects.toThrow()
  await expect(listCategoryAccessMembers(category, controller.signal)).rejects.toThrow()
  expect(abortSignal).toHaveBeenCalledWith(controller.signal)
  expect(rpc).toHaveBeenCalledTimes(1)
})

it("sends only the bound versioned decision, disabling SDK retries even on ambiguous failure", async () => {
  const retry = jest.fn().mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: { code: "40001" } })
  rpc.mockReturnValue({ retry })
  await setCategoryMemberAccess(category, member, binding, 0, true)
  await expect(setCategoryMemberAccess(category, member, binding, 4, false)).rejects.toThrow(/could not confirm/i)
  expect(rpc.mock.calls).toEqual([true, false].map((p_granted, i) => ["set_category_member_access", {
    p_category_id: category, p_member_id: member, p_binding: binding, p_expected_revision: i === 0 ? 0 : 4, p_granted,
  }]))
  expect(retry.mock.calls).toEqual([[false], [false]])
})

it("makes no RPC for invalid IDs, revisions, access choices, or unavailable clients", async () => {
  await expect(listCategoryAccessMembers("invalid")).rejects.toThrow()
  for (const args of [["invalid", member, binding, 0, true], [category, "invalid", binding, 0, false],
    [category, member, "invalid", 0, false], [category, member, binding, NaN, true],
    [category, member, binding, "0", true], [category, member, binding, 0, 1]]) {
    await expect(setCategoryMemberAccess(...args as Parameters<typeof setCategoryMemberAccess>)).rejects.toThrow()
  }
  for (const marker of ["_isDemo", "_isMock"] as const) {
    client[marker] = true
    await expect(listCategoryAccessMembers(category)).rejects.toThrow()
    await expect(setCategoryMemberAccess(category, member, binding, 0, true)).rejects.toThrow()
    client[marker] = false
  }
  expect(rpc).not.toHaveBeenCalled()
})