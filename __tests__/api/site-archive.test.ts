/** @jest-environment node */
import { POST } from "@/app/api/sites/archive/route"
import { sendOwnershipInvitation } from "@/lib/sites/send-ownership-invitation"
import { POST as cancel } from "@/app/api/sites/transfer-ownership/cancel/route"
import { POST as transfer } from "@/app/api/sites/transfer-ownership/route"
import { GET as transferStatus } from "@/app/api/sites/transfer-ownership/status/route"
import { createClient as createAuthClient } from "@supabase/supabase-js"
import { createClient, createServiceClient } from "@/lib/supabase/server"
import { checkRateLimit, hashRedisKeyPart } from "@/lib/redis/control-plane"

jest.mock("@/lib/sites/send-ownership-invitation", () => ({ sendOwnershipInvitation: jest.fn() }))
jest.mock("@supabase/supabase-js", () => ({ createClient: jest.fn() }))
jest.mock("@/lib/supabase/server", () => ({ createClient: jest.fn(), createServiceClient: jest.fn() }))
jest.mock("@/lib/redis/control-plane", () => ({
  ...jest.requireActual("@/lib/redis/control-plane"),
  checkRateLimit: jest.fn(),
  hashRedisKeyPart: jest.fn(),
}))

const siteId = "00000000-0000-4000-8000-000000000001"
const userId = "00000000-0000-4000-8000-000000000002"
const password = " test-password-with-spaces "
let userClient: any
let siteQuery: any
let verifier: any
let admin: any

function request(body: unknown = { siteId, password }, headers: Record<string, string> = {}) {
  return new Request("http://localhost:3000/api/sites/archive", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: "sb-session=test", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  })
}

function statusRequest(id = siteId, cookie = "sb-session=test") {
  return new Request(`http://localhost:3000/api/sites/transfer-ownership/status?${new URLSearchParams({ siteId: id })}`, {
    headers: { cookie },
  })
}

beforeEach(() => {
  jest.clearAllMocks()
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co"
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-publishable-key"
  siteQuery = {
    select: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    maybeSingle: jest.fn().mockResolvedValue({ data: { user_id: userId, archived_at: null }, error: null }),
  }
  userClient = {
    auth: { getUser: jest.fn().mockResolvedValue({ data: { user: { id: userId, email: "owner@example.test" } }, error: null }) },
    rpc: jest.fn(async (name: string) => ({ data: name === 'current_user_site_role' ? 'owner' : false, error: null })),
    from: jest.fn().mockReturnValue(siteQuery),
  }
  verifier = { auth: { signInWithPassword: jest.fn().mockResolvedValue({ data: { user: { id: userId } }, error: null }) } }
  admin = { rpc: jest.fn().mockResolvedValue({ data: true, error: null }) }
  jest.mocked(createClient).mockResolvedValue(userClient)
  jest.mocked(createServiceClient).mockResolvedValue(admin)
  jest.mocked(createAuthClient).mockReturnValue(verifier)
  jest.mocked(hashRedisKeyPart).mockResolvedValue("user-hash")
  jest.mocked(checkRateLimit).mockResolvedValue({ allowed: true, limit: 5, remaining: 4, resetMs: 300000 })
})

it.each([null, "2026-12-08T07:30:00.123456+00:00"])("returns only the uncached invitation expiry (%s)", async expiresAt => {
  userClient.rpc.mockResolvedValueOnce({ data: "owner" }).mockResolvedValueOnce({ data: false })
    .mockResolvedValueOnce({ data: expiresAt })
  const response = await transferStatus(statusRequest())
  expect(await response.json()).toEqual({ expiresAt })
  expect(response.headers.get("Cache-Control")).toBe("private, no-store")
  expect(userClient.rpc).toHaveBeenLastCalledWith("read_site_ownership_invitation_expiry", { p_site_id: siteId })
  expect(createServiceClient).not.toHaveBeenCalled()
  expect(createAuthClient).not.toHaveBeenCalled()
})

it("rejects invalid, unauthenticated and unauthorized status requests before reading the invitation", async () => {
  expect((await transferStatus(statusRequest("invalid"))).status).toBe(400)
  expect((await transferStatus(statusRequest(siteId, ""))).status).toBe(401)
  expect(createClient).not.toHaveBeenCalled()
  userClient.rpc.mockResolvedValueOnce({ data: null })
  expect((await transferStatus(statusRequest())).status).toBe(403)
  userClient.rpc.mockResolvedValueOnce({ data: "owner" }).mockResolvedValueOnce({ data: true })
  expect((await transferStatus(statusRequest())).status).toBe(403)
  expect(userClient.rpc.mock.calls.every(([name]: [string]) => name !== "read_site_ownership_invitation_expiry")).toBe(true)
})

it("reports a status read failure without claiming there is no invitation", async () => {
  userClient.rpc.mockResolvedValueOnce({ data: "owner" }).mockResolvedValueOnce({ data: false })
    .mockResolvedValueOnce({ error: { message: "private database details" } })
  const response = await transferStatus(statusRequest())
  expect(response.status).toBe(503)
  expect(await response.json()).toEqual({ error: "Unable to check for a pending ownership invitation" })
})

it("archives only after authenticating, checking ownership and verifying the exact password", async () => {
  const response = await POST(request())
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ success: true })
  expect(createClient).toHaveBeenCalledWith(true)
  expect(siteQuery.eq).toHaveBeenCalledWith("id", siteId)
  expect(verifier.auth.signInWithPassword).toHaveBeenCalledWith({ email: "owner@example.test", password })
  expect(createAuthClient).toHaveBeenCalledWith(expect.any(String), expect.any(String), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  expect(checkRateLimit).toHaveBeenCalledWith("rl:v1:site-archive:user:user-hash", {
    limit: 5, windowSeconds: 300, failureMode: "closed",
  })
  expect(createServiceClient).toHaveBeenCalledWith(true)
  expect(admin.rpc).toHaveBeenCalledWith("archive_site", { p_site_id: siteId, p_actor_id: userId })
  expect(verifier.auth.signInWithPassword.mock.invocationCallOrder[0])
    .toBeLessThan(jest.mocked(createServiceClient).mock.invocationCallOrder[0])
})

it("rejects missing credentials before accessing Supabase", async () => {
  expect((await POST(request(undefined, { cookie: "" }))).status).toBe(401)
  expect(createClient).not.toHaveBeenCalled()
  expect(createServiceClient).not.toHaveBeenCalled()
})

it("rejects an expired session", async () => {
  userClient.auth.getUser.mockResolvedValue({ data: { user: null }, error: null })
  expect((await POST(request())).status).toBe(401)
  expect(createAuthClient).not.toHaveBeenCalled()
})

it.each([null, "marketing", "collaborator"])("rejects cross-tenant or non-manager role %s", async (role) => {
  userClient.rpc.mockResolvedValue({ data: role, error: null })
  expect((await POST(request())).status).toBe(403)
  expect(userClient.from).not.toHaveBeenCalled()
  expect(createServiceClient).not.toHaveBeenCalled()
})

it.each(["admin", "owner"])("rejects a delegated %s who is not the actual owner", async (role) => {
  userClient.rpc.mockResolvedValue({ data: role, error: null })
  siteQuery.maybeSingle.mockResolvedValue({ data: { user_id: "other-user" }, error: null })
  expect((await POST(request())).status).toBe(403)
  expect(createAuthClient).not.toHaveBeenCalled()
  expect(createServiceClient).not.toHaveBeenCalled()
})

it.each([
  { siteId, password: "" },
  { siteId: "demo-site", password },
  { siteId, password: 123 },
  { siteId, password: "x".repeat(1025) },
  { siteId, password, userId: "forged" },
  { siteId, password, email: "other@example.test" },
  "{invalid-json",
])("rejects malformed input without checking passwords", async (body) => {
  expect((await POST(request(body))).status).toBe(400)
  expect(createClient).not.toHaveBeenCalled()
  expect(createAuthClient).not.toHaveBeenCalled()
})

it("rejects oversized streaming bodies and incorrect content types", async () => {
  expect((await POST(request("x".repeat(8193)))).status).toBe(413)
  expect((await POST(request(undefined, { "content-length": "9000" }))).status).toBe(413)
  expect((await POST(request(undefined, { "content-type": "text/plain" }))).status).toBe(415)
  expect(createServiceClient).not.toHaveBeenCalled()
})

it.each([false, true])("fails closed on throttling or unavailable admission (%s)", async (unavailable) => {
  jest.mocked(checkRateLimit).mockResolvedValue({ allowed: false, unavailable, limit: 5, remaining: 0, resetMs: 300000 })
  expect((await POST(request())).status).toBe(unavailable ? 503 : 429)
  expect(createAuthClient).not.toHaveBeenCalled()
  expect(createServiceClient).not.toHaveBeenCalled()
})

it.each([
  { data: { user: null }, error: { message: "secret provider detail" } },
  { data: { user: { id: "other-user" } }, error: null },
])("rejects incorrect passwords and mismatched verified identities", async (result) => {
  verifier.auth.signInWithPassword.mockResolvedValue(result)
  const response = await POST(request())
  expect(response.status).toBe(403)
  expect(JSON.stringify(await response.json())).not.toContain("secret provider detail")
  expect(createServiceClient).not.toHaveBeenCalled()
})

it("does not mutate when the owner has no email/password identity", async () => {
  userClient.auth.getUser.mockResolvedValue({ data: { user: { id: userId } }, error: null })
  expect((await POST(request())).status).toBe(400)
  expect(createAuthClient).not.toHaveBeenCalled()
  expect(createServiceClient).not.toHaveBeenCalled()
})

it("rejects an archived site and reports database failures without leaking details", async () => {
  siteQuery.maybeSingle.mockResolvedValueOnce({ data: { user_id: userId, archived_at: "2026-09-29" }, error: null })
  expect((await POST(request())).status).toBe(409)
  expect(createServiceClient).not.toHaveBeenCalled()

  admin.rpc.mockResolvedValueOnce({ data: null, error: { message: "secret SQL detail" } })
  const response = await POST(request())
  expect(response.status).toBe(500)
  expect(JSON.stringify(await response.json())).not.toContain("secret SQL detail")
})

it("does not report success for an empty RPC result", async () => {
  admin.rpc.mockResolvedValue({ data: null, error: null })
  expect((await POST(request())).status).toBe(500)
})

it("fails closed if ownership cannot be read", async () => {
  siteQuery.maybeSingle.mockResolvedValue({ data: null, error: { message: "database unavailable" } })
  expect((await POST(request())).status).toBe(503)
  expect(createServiceClient).not.toHaveBeenCalled()
})

it.each(["40P01", "40001"])("retries a confirmed transaction rollback (%s), without repeating password verification", async (code) => {
  admin.rpc.mockResolvedValueOnce({ data: null, error: { code } })
  expect((await POST(request())).status).toBe(200)
  expect(admin.rpc).toHaveBeenCalledTimes(2)
  expect(verifier.auth.signInWithPassword).toHaveBeenCalledTimes(1)
})

it("bounds transaction retries and does not retry ambiguous failures", async () => {
  admin.rpc.mockResolvedValue({ data: null, error: { code: "40P01" } })
  expect((await POST(request())).status).toBe(500)
  expect(admin.rpc).toHaveBeenCalledTimes(3)
  admin.rpc.mockReset().mockResolvedValue({ data: null, error: { message: "network error" } })
  expect((await POST(request())).status).toBe(500)
  expect(admin.rpc).toHaveBeenCalledTimes(1)
})

describe("site ownership transfer by exact email", () => {
  const newOwnerId = "00000000-0000-4000-8000-000000000003"
  const invitationId = "00000000-0000-4000-8000-000000000004"
  const email = "external@example.test"
  const body = { siteId, email, password }

  it("normalizes the email and transfers to an existing nonmember without listing users or sending mail", async () => {
    admin.rpc.mockResolvedValue({ data: { status: "transferred", newOwnerId }, error: null })
    // The actor is restricted at another site. Global restrictions must not affect this site.
    userClient.rpc.mockImplementation(async (name: string) => ({ data: name === "current_user_site_role" ? "owner" : name === "current_user_has_location_restrictions", error: null }))
    const response = await transfer(request({ ...body, email: "  EXTERNAL@example.test " }))
    expect(await response.json()).toEqual({ success: true, status: "transferred", newOwnerId })
    expect(userClient.rpc).toHaveBeenCalledWith("current_user_has_site_location_restrictions", { p_site_id: siteId })
    expect(createServiceClient).toHaveBeenCalledWith(true, { access: "system" })
    expect(verifier.auth.signInWithPassword.mock.invocationCallOrder[0]).toBeLessThan(jest.mocked(createServiceClient).mock.invocationCallOrder[0])
    expect(admin.rpc).toHaveBeenCalledWith("request_site_ownership_transfer", { p_site_id: siteId, p_user_id: userId, p_email: email })
    expect(sendOwnershipInvitation).not.toHaveBeenCalled()
  })

  it("delivers mail only for an authorized pending intent, without returning the invitation ID", async () => {
    admin.rpc.mockResolvedValue({ data: { status: "invitation_required", invitationId }, error: null })
    expect(await (await transfer(request(body))).json()).toEqual({ success: true, status: "invited" })
    expect(sendOwnershipInvitation).toHaveBeenCalledWith(email, invitationId)
    jest.mocked(sendOwnershipInvitation).mockRejectedValueOnce(new Error("private provider failure"))
    const response = await transfer(request(body))
    expect(response.status).toBe(503)
    expect(await response.text()).not.toContain("private provider failure")
  })

  it.each([true, null, { status: "invitation_required", invitationId: "invalid" }, { status: "transferred" }])("does not send mail or report success on an invalid decision", async data => {
    admin.rpc.mockResolvedValue({ data, error: null })
    expect((await transfer(request(body))).status).toBe(500)
    expect(sendOwnershipInvitation).not.toHaveBeenCalled()
  })

  it.each([{ siteId, password, newOwnerId }, { ...body, actorId: newOwnerId }, { ...body, email: "invalid" }])("rejects forged and malformed requests before lookup", async input => {
    expect((await transfer(request(input))).status).toBe(400)
    expect(createClient).not.toHaveBeenCalled()
  })

  it.each([transfer, cancel])("denies a delegated owner or wrong password before privileged access", async handler => {
    const payload = handler === transfer ? body : { siteId, password }
    siteQuery.maybeSingle.mockResolvedValueOnce({ data: { user_id: newOwnerId }, error: null })
    expect((await handler(request(payload))).status).toBe(403)
    verifier.auth.signInWithPassword.mockResolvedValueOnce({ data: {}, error: { message: "wrong password" } })
    expect((await handler(request(payload))).status).toBe(403)
    expect(createServiceClient).not.toHaveBeenCalled()
    expect(sendOwnershipInvitation).not.toHaveBeenCalled()
  })

  it("only cancels the confirmed owner's intent and does not send mail", async () => {
    const response = await cancel(request({ siteId, password }))
    expect(await response.json()).toEqual({ success: true })
    expect(admin.rpc).toHaveBeenCalledWith("cancel_site_ownership_transfer", { p_site_id: siteId, p_user_id: userId })
    expect(sendOwnershipInvitation).not.toHaveBeenCalled()
  })

  it.each([["42501", 403], ["22023", 409], ["P0002", 409], ["23514", 409], ["55P03", 409], ["40001", 409], ["unknown", 500]])("sanitizes error %s without replay or delivery", async (code, status) => {
    admin.rpc.mockResolvedValue({ data: null, error: { code, message: "private SQL detail" } })
    const response = await transfer(request(body))
    expect(response.status).toBe(status)
    expect(await response.text()).not.toContain("private SQL detail")
    expect(admin.rpc).toHaveBeenCalledTimes(1)
    expect(sendOwnershipInvitation).not.toHaveBeenCalled()
  })
})
