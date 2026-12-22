import "server-only"
import { randomUUID } from "node:crypto"
import { configuredApiUrl } from "@/lib/http/api-proxy-security"

type Message = {
  kind: "orders" | "sales" | "bills" | "quotations" | "booking"
  to: string[]
  subject: string
  html: string
  text?: string
  attachments: { filename: string; content: string; type: string; disposition: string }[]
}

export async function sendTransactionalEmail(message: Message): Promise<{ success: true } | { error: string }> {
  const target = configuredApiUrl(null, "/api/internal/transactional-email")
  const key = process.env.SERVICE_API_KEY?.trim()
  if (!target || !key) return { error: "Transactional email is not configured." }
  // One operation per deliberate send. Never retry an uncertain delivery automatically.
  const body = JSON.stringify({ ...message, operationId: randomUUID() })
  if (Buffer.byteLength(body) > 4_300_000) return { error: "Email exceeds the attachment size limit." }
  try {
    const response = await fetch(target, {
      method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(30_000),
      headers: { "content-type": "application/json", "x-api-key": key }, body,
    })
    if (response.status === 202 && (await response.json())?.success === true) return { success: true }
    console.warn("Transactional email not accepted", message.kind, response.status)
  } catch {
    console.warn("Transactional email request unconfirmed", message.kind)
  }
  return { error: "Email acceptance could not be confirmed. Check before sending again." }
}
