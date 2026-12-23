import fs from "node:fs"
import path from "node:path"

describe("document delivery audit boundaries", () => {
  it.each([
    "app/orders/send-actions.ts",
    "app/sales/send-actions.ts",
    "app/bills/send-actions.ts",
    "app/quotations/actions.ts",
  ])("%s leaves status and audit timestamps to durable provider receipts", (relativePath) => {
    const source = fs.readFileSync(
      path.join(process.cwd(), relativePath),
      "utf8"
    )
    const send = source.match(/export async function send\w+\(id: string\)[\s\S]*?\n\}/)?.[0]
    expect(send).toMatch(/await documentEmailContext\(/)
    expect(send).toMatch(/return send(?:Document|Quotation)Email\(\{\s*context,/)
    expect(send).not.toMatch(/last_emailed_at:|updateQuotationStatus\(|emailed: true|Email was delivered/)
  })
})
