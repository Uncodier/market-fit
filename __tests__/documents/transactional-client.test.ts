/** @jest-environment node */
import { randomUUID } from "node:crypto"
import { sendDocumentEmail } from "@/app/documents/send-document-email"

jest.mock("server-only", () => ({}), { virtual: true })
jest.mock("@/lib/redis/control-plane", () => ({ checkRateLimit: jest.fn().mockResolvedValue({ allowed: true }) }))
const original = process.env
const key = randomUUID()
const params = {
  context: { siteId: randomUUID(), documentId: randomUUID(), actorId: randomUUID() },
  toEmail: "buyer@example.test", subject: "Order", siteName: "Store", docRef: "1",
  totalLabel: "$12", viewLink: "https://store.example.test/so/example",
  pdfBase64: Buffer.from("%PDF-1.7").toString("base64"), pdfFilename: "order-1.pdf",
  i18nPrefix: "orders" as const,
}

beforeEach(() => {
  jest.clearAllMocks()
  process.env = { ...original, SERVICE_API_KEY: key, API_SERVER_URL: "https://api.example.test" }
  delete process.env.TRANSACTIONAL_EMAIL_SERVICE_KEY
  jest.spyOn(console, "error").mockImplementation(() => {})
})
afterEach(() => {
  process.env = original
  jest.restoreAllMocks()
})

it("sends the PDF only to the configured API without provider settings", async () => {
  const fetch = jest.spyOn(global, "fetch").mockImplementation(async (_, init) => Response.json({
    success: true, queued: true, operationId: JSON.parse(String(init?.body)).operationId,
  }, { status: 202 }))
  expect(await sendDocumentEmail(params)).toEqual({ success: true, emailStatus: "processing" })
  const [url, options] = fetch.mock.calls[0]
  expect(String(url)).toBe("https://api.example.test/api/internal/transactional-email")
  expect(options).toMatchObject({ redirect: "error", headers: { "x-api-key": key } })
  const body = JSON.parse(String(options?.body))
  expect(body).toMatchObject({ context: params.context, kind: "orders", to: [params.toEmail], operationId: expect.any(String) })
  expect(body.attachments[0].content).toBe(params.pdfBase64)
  expect(body).not.toHaveProperty("from")
  expect(body).not.toHaveProperty("apiKey")
})

it("uses a dedicated mail credential without falling back on refusal", async () => {
  const dedicated = randomUUID()
  process.env.TRANSACTIONAL_EMAIL_SERVICE_KEY = dedicated
  const fetch = jest.spyOn(global, "fetch").mockResolvedValue(new Response(null, { status: 401 }))
  expect(await sendDocumentEmail(params)).toMatchObject({ emailStatus: "not_sent" })
  expect(fetch.mock.calls[0][1]?.headers).toMatchObject({ "x-api-key": dedicated })
  expect(fetch).toHaveBeenCalledTimes(1)
})

it.each([200, 202, 502, 503, 504])("never retries or accepts an unconfirmed response (%i)", async status => {
  const fetch = jest.spyOn(global, "fetch").mockResolvedValue(Response.json({ success: false, error: "private" }, { status }))
  const result = await sendDocumentEmail(params)
  expect(result).toMatchObject({ emailStatus: "unconfirmed" })
  const { operationId } = JSON.parse(String(fetch.mock.calls[0][1]?.body))
  expect(console.error).toHaveBeenCalledWith("Transactional email not confirmed", { kind: "orders", operationId, status })
  expect(JSON.stringify(result)).not.toContain(operationId)
  expect(JSON.stringify(result)).not.toContain("private")
  expect(fetch).toHaveBeenCalledTimes(1)
})

it.each([400, 401, 403, 415, 429])("distinguishes a pre-dispatch rejection (%i)", async status => {
  const fetch = jest.spyOn(global, "fetch").mockResolvedValue(Response.json({ success: false }, { status }))
  expect(await sendDocumentEmail(params)).toEqual({ emailStatus: "not_sent", error: expect.stringContaining("support") })
  expect(fetch).toHaveBeenCalledTimes(1)
})

it("keeps missing configuration internal and never attempts a send", async () => {
  delete process.env.SERVICE_API_KEY
  const fetch = jest.spyOn(global, "fetch")
  expect(await sendDocumentEmail(params)).toEqual({ emailStatus: "not_sent", error: expect.stringContaining("support") })
  expect(console.error).toHaveBeenCalledWith("Transactional email unavailable", expect.objectContaining({ reason: "configuration" }))
  expect(fetch).not.toHaveBeenCalled()
})

it("catches the API's PDF limit before dispatch", async () => {
  const fetch = jest.spyOn(global, "fetch")
  const result = await sendDocumentEmail({ ...params, pdfBase64: "A".repeat(4_000_004) })
  expect(result).toMatchObject({ emailStatus: "too_large" })
  expect(fetch).not.toHaveBeenCalled()
})

it.each(["timeout", "invalid_confirmation", "transport"])("records only safe diagnostics on %s", async reason => {
  const fetch = jest.spyOn(global, "fetch")
  if (reason === "invalid_confirmation") fetch.mockResolvedValue(new Response("private", { status: 202 }))
  else fetch.mockRejectedValue(Object.assign(new Error("private"), { name: reason === "timeout" ? "TimeoutError" : "TypeError" }))
  const result = await sendDocumentEmail(params)
  expect(result).toMatchObject({ emailStatus: "unconfirmed" })
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(console.error).toHaveBeenCalledWith("Transactional email not confirmed", expect.objectContaining({ reason }))
  const output = JSON.stringify([result, jest.mocked(console.error).mock.calls])
  for (const value of [key, "private", params.toEmail, params.viewLink, params.pdfBase64]) expect(output).not.toContain(value)
})
