/** @jest-environment node */
import { randomUUID } from "node:crypto"
import { sendDocumentEmail } from "@/app/documents/send-document-email"

jest.mock("server-only", () => ({}), { virtual: true })
const original = process.env
const key = randomUUID()
const params = {
  toEmail: "buyer@example.test", subject: "Order", siteName: "Store", docRef: "1",
  totalLabel: "$12", viewLink: "https://store.example.test/so/example",
  pdfBase64: Buffer.from("%PDF-1.7").toString("base64"), pdfFilename: "order-1.pdf",
  i18nPrefix: "orders" as const,
}

beforeEach(() => {
  jest.clearAllMocks()
  process.env = { ...original, SERVICE_API_KEY: key, API_SERVER_URL: "https://api.example.test" }
  jest.spyOn(console, "warn").mockImplementation(() => {})
})
afterEach(() => {
  process.env = original
  jest.restoreAllMocks()
})

it("sends the PDF only to the configured API without provider settings", async () => {
  const fetch = jest.spyOn(global, "fetch").mockResolvedValue(Response.json({ success: true }, { status: 202 }))
  expect(await sendDocumentEmail(params)).toEqual({ success: true })
  const [url, options] = fetch.mock.calls[0]
  expect(String(url)).toBe("https://api.example.test/api/internal/transactional-email")
  expect(options).toMatchObject({ redirect: "error", headers: { "x-api-key": key } })
  const body = JSON.parse(String(options?.body))
  expect(body).toMatchObject({ kind: "orders", to: [params.toEmail], operationId: expect.any(String) })
  expect(body.attachments[0].content).toBe(params.pdfBase64)
  expect(body).not.toHaveProperty("from")
  expect(body).not.toHaveProperty("apiKey")
})

it.each([200, 202, 401, 502])("never retries or accepts an unconfirmed response (%i)", async status => {
  const fetch = jest.spyOn(global, "fetch").mockResolvedValue(Response.json({ success: false, error: "private" }, { status }))
  const result = await sendDocumentEmail(params)
  expect(result).toHaveProperty("error")
  expect(JSON.stringify(result)).not.toContain("private")
  expect(fetch).toHaveBeenCalledTimes(1)
})
